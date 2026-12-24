const { existsSync, mkdirSync, readFileSync, writeFileSync } = require("node:fs");
const { join, resolve } = require("node:path");

function median(values) {
  const sorted = [...values].sort((left, right) => left - right);
  return sorted[Math.floor(sorted.length / 2)];
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

async function run() {
  const vscode = require("vscode");
  const mode = process.env.FASTMD_BENCHMARK_MODE;
  const resultPath = process.env.FASTMD_BENCHMARK_RESULT;
  assert(mode === "default" || mode === "fastmd", "FASTMD_BENCHMARK_MODE must be default or fastmd");
  assert(resultPath, "FASTMD_BENCHMARK_RESULT is required");

  const extension = vscode.extensions.getExtension("ShunsukeF.fastmd");
  assert(extension, "ShunsukeF.fastmd was not discovered");
  const workspacePath = vscode.workspace.workspaceFolders?.[0]?.uri;
  assert(workspacePath, "Benchmark workspace was not opened");

  const configuredBlockCount = Number.parseInt(process.env.FASTMD_BENCHMARK_BLOCKS ?? "200", 10);
  const blockCount = Number.isSafeInteger(configuredBlockCount) && configuredBlockCount > 0
    ? configuredBlockCount
    : 200;
  const editBlockIndex = Math.floor(blockCount / 2);
  const replacement = "Updated paragraph. The result remains plain Markdown.";
  const originalBlocks = Array.from({ length: blockCount }, (_, index) =>
    `Paragraph ${index}. Fastmd keeps this document as plain Markdown.`);
  const markdown = `${originalBlocks.join("\n\n")}\n`;
  const updatedBlocks = [...originalBlocks];
  updatedBlocks[editBlockIndex] = replacement;
  const updatedMarkdown = `${updatedBlocks.join("\n\n")}\n`;
  const documentUri = vscode.Uri.joinPath(workspacePath, "fastmd-benchmark.md");
  writeFileSync(documentUri.fsPath, markdown, "utf8");

  const association = mode === "fastmd" ? "fastmd.editor" : "default";
  await vscode.workspace.getConfiguration("workbench").update(
    "editorAssociations",
    { "*.md": association },
    vscode.ConfigurationTarget.Workspace,
  );

  async function measureOpen() {
    const started = performance.now();
    let openError;
    void vscode.commands.executeCommand("vscode.open", documentUri).then(undefined, (error) => {
      openError = error;
    });
    let renderMetrics;
    const deadline = started + 15000;
    while (performance.now() < deadline) {
      if (openError) throw openError;
      const tabs = vscode.window.tabGroups.all.flatMap((group) => group.tabs);
      const matchingTab = tabs.some((tab) => tab.input instanceof vscode.TabInputCustom
        ? mode === "fastmd" && tab.input.viewType === "fastmd.editor"
        : mode === "default" && tab.input instanceof vscode.TabInputText);
      if (matchingTab) {
        if (mode === "default") {
          if (vscode.window.activeTextEditor?.document.uri.toString() === documentUri.toString()) break;
        } else {
          try {
            renderMetrics = await vscode.commands.executeCommand("fastmd.waitUntilRendered", documentUri);
            break;
          } catch (error) {
            if (!(error instanceof Error) || !error.message.includes("state was not created")) throw error;
          }
        }
      }
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    assert(performance.now() < deadline, `${mode} default-editor open timed out`);
    assert(mode !== "fastmd" || extension.isActive, "Fastmd was not activated by the default editor association");
    return {
      readyMilliseconds: performance.now() - started,
      parseMilliseconds: renderMetrics?.parseMilliseconds,
      renderMilliseconds: renderMetrics?.renderMilliseconds,
    };
  }

  const firstOpen = await measureOpen();
  const editStarted = performance.now();
  if (mode === "default") {
    const editor = vscode.window.activeTextEditor;
    assert(editor, "The built-in editor was not active for the edit benchmark");
    const line = editBlockIndex * 2;
    const lineRange = editor.document.lineAt(line).range;
    editor.selection = new vscode.Selection(lineRange.start, lineRange.end);
    await vscode.commands.executeCommand("type", { text: replacement });
  } else {
    await vscode.commands.executeCommand("fastmd.benchmarkEdit", documentUri, editBlockIndex, replacement);
  }
  await vscode.commands.executeCommand("workbench.action.files.save");
  const editDeadline = editStarted + 15000;
  while (performance.now() < editDeadline) {
    const saved = (await vscode.workspace.fs.readFile(documentUri)).toString();
    if (saved === updatedMarkdown) break;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  const persistedMarkdown = (await vscode.workspace.fs.readFile(documentUri)).toString();
  assert(persistedMarkdown === updatedMarkdown, `${mode} edit did not produce the expected Markdown`);
  const editMilliseconds = performance.now() - editStarted;

  await vscode.commands.executeCommand("workbench.action.closeAllEditors");
  const reopen = await measureOpen();
  const result = {
    mode,
    association,
    blocks: blockCount,
    bytes: Buffer.byteLength(markdown),
    editBlockIndex,
    readyMilliseconds: firstOpen.readyMilliseconds,
    editMilliseconds,
    parseMilliseconds: firstOpen.parseMilliseconds,
    renderMilliseconds: firstOpen.renderMilliseconds,
    reopenMilliseconds: reopen.readyMilliseconds,
    reopenParseMilliseconds: reopen.parseMilliseconds,
    reopenRenderMilliseconds: reopen.renderMilliseconds,
    fastmdActivated: mode === "fastmd" ? extension.isActive : false,
  };
  writeFileSync(resultPath, JSON.stringify(result), "utf8");
}

async function main() {
  const { runTests } = require("@vscode/test-electron");
  delete process.env.ELECTRON_RUN_AS_NODE;

  const root = resolve(__dirname, "..");
  const runRoot = join(root, "tmp", `fastmd-default-benchmark-${Date.now()}`);
  const executable = process.env.VSCODE_EXECUTABLE || join(process.env.LOCALAPPDATA, "Programs", "Microsoft VS Code", "Code.exe");
  assert(existsSync(executable), `VS Code executable was not found: ${executable}`);
  const samples = { default: [], fastmd: [] };
  const configuredRounds = Number.parseInt(process.env.FASTMD_BENCHMARK_ROUNDS ?? "3", 10);
  const rounds = Number.isSafeInteger(configuredRounds) && configuredRounds > 0
    ? configuredRounds
    : 3;

  for (let round = 0; round < rounds; round += 1) {
    const order = round % 2 === 0 ? ["default", "fastmd"] : ["fastmd", "default"];
    for (const mode of order) {
      const sampleRoot = join(runRoot, `${round + 1}-${mode}`);
      const resultPath = join(sampleRoot, "result.json");
      mkdirSync(join(sampleRoot, "workspace"), { recursive: true });
      mkdirSync(join(sampleRoot, "extensions"), { recursive: true });
      process.env.FASTMD_BENCHMARK_MODE = mode;
      process.env.FASTMD_BENCHMARK_RESULT = resultPath;
      console.log(`Benchmarking first Markdown open with ${mode} as the default editor (${round + 1}/${rounds})`);
      await runTests({
        vscodeExecutablePath: executable,
        extensionDevelopmentPath: join(root, "extensions", "fastmd"),
        extensionTestsPath: __filename,
        launchArgs: [
          join(sampleRoot, "workspace"),
          "--disable-workspace-trust",
          "--skip-welcome",
          "--skip-release-notes",
          "--disable-extensions",
          `--user-data-dir=${join(sampleRoot, "user-data")}`,
          `--extensions-dir=${join(sampleRoot, "extensions")}`,
        ],
      });
      assert(existsSync(resultPath), `Benchmark did not produce ${resultPath}`);
      samples[mode].push(JSON.parse(readFileSync(resultPath, "utf8")));
    }
  }

  const ready = (mode) => samples[mode].map((sample) => sample.readyMilliseconds);
  const edits = (mode) => samples[mode].map((sample) => sample.editMilliseconds);
  const reopened = (mode) => samples[mode].map((sample) => sample.reopenMilliseconds);
  const parseTimes = samples.fastmd.map((sample) => sample.parseMilliseconds);
  const renderTimes = samples.fastmd.map((sample) => sample.renderMilliseconds);
  const reopenParseTimes = samples.fastmd.map((sample) => sample.reopenParseMilliseconds);
  const reopenRenderTimes = samples.fastmd.map((sample) => sample.reopenRenderMilliseconds);
  const result = {
    scenario: "Fresh VS Code profile; replace paragraph 101 through each editor's native input path and save the same Markdown result",
    rounds,
    sample: {
      blocks: samples.default[0].blocks,
      bytes: samples.default[0].bytes,
      editBlockIndex: samples.default[0].editBlockIndex,
    },
    measured: "Separate medians for ready-to-edit and replace-to-disk-persisted completion; editor-specific input paths intentionally differ",
    defaultMilliseconds: median(ready("default")),
    fastmdMilliseconds: median(ready("fastmd")),
    defaultEditMilliseconds: median(edits("default")),
    fastmdEditMilliseconds: median(edits("fastmd")),
    defaultReopenMilliseconds: median(reopened("default")),
    fastmdReopenMilliseconds: median(reopened("fastmd")),
    fastmdMedianParseMilliseconds: median(parseTimes),
    fastmdMedianRenderMilliseconds: median(renderTimes),
    fastmdMedianReopenParseMilliseconds: median(reopenParseTimes),
    fastmdMedianReopenRenderMilliseconds: median(reopenRenderTimes),
    raw: {
      defaultMilliseconds: ready("default").map((value) => Number(value.toFixed(2))),
      fastmdMilliseconds: ready("fastmd").map((value) => Number(value.toFixed(2))),
      defaultEditMilliseconds: edits("default").map((value) => Number(value.toFixed(2))),
      fastmdEditMilliseconds: edits("fastmd").map((value) => Number(value.toFixed(2))),
      defaultReopenMilliseconds: reopened("default").map((value) => Number(value.toFixed(2))),
      fastmdReopenMilliseconds: reopened("fastmd").map((value) => Number(value.toFixed(2))),
      fastmdParseMilliseconds: parseTimes.map((value) => Number(value.toFixed(2))),
      fastmdRenderMilliseconds: renderTimes.map((value) => Number(value.toFixed(2))),
      fastmdReopenParseMilliseconds: reopenParseTimes.map((value) => Number(value.toFixed(2))),
      fastmdReopenRenderMilliseconds: reopenRenderTimes.map((value) => Number(value.toFixed(2))),
    },
  };
  console.log(`FASTMD_DEFAULT_BENCHMARK=${JSON.stringify(result)}`);
}

module.exports = { run };
if (require.main === module) {
  main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}
