const assert = require("node:assert/strict");
const { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } = require("node:fs");
const { join } = require("node:path");
const vscode = require("vscode");

const delay = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));

function workspaceStorageFolders(userDataDir) {
  const root = join(userDataDir, "User", "workspaceStorage");
  if (!existsSync(root)) return [];
  return readdirSync(root, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => join(root, entry.name));
}

function sessionFixture(id, firstRequest, correction) {
  return JSON.stringify({
    kind: 0,
    v: {
      sessionId: id,
      requests: [
        {
          requestId: `${id}-1`,
          timestamp: Date.now() - 2000,
          message: { text: firstRequest },
          response: [{ kind: "markdownContent", value: "作業を開始した。" }],
          promptTokens: 100,
          completionTokens: 20,
          modelId: "copilot/example",
          modelConfiguration: { contextSize: 200000 },
          modelState: { value: 1 },
        },
        {
          requestId: `${id}-2`,
          timestamp: Date.now() - 1000,
          message: { text: correction },
          response: [{ kind: "markdownContent", value: "修正した。" }],
          promptTokens: 200,
          completionTokens: 20,
          modelId: "copilot/example",
          modelConfiguration: { contextSize: 200000 },
          modelState: { value: 1 },
        },
      ],
      inputState: { mode: { kind: "agent" } },
    },
  });
}

async function installSessionFixtures(userDataDir) {
  const folders = workspaceStorageFolders(userDataDir);
  assert.ok(folders.length > 0, "workspace storage folder was not created");
  const folder = folders.sort((left, right) => right.localeCompare(left))[0];
  const chatSessions = join(folder, "chatSessions");
  mkdirSync(chatSessions, { recursive: true });
  writeFileSync(join(chatSessions, "one.jsonl"), sessionFixture("one", "チャットA: 認証画面を完成させる", "勝手に消さないで"), "utf8");
  writeFileSync(join(chatSessions, "two.jsonl"), sessionFixture("two", "チャットB: 帳票出力だけ直す", "この画面は変更しないで"), "utf8");
}

function storageFiles(root, prefix) {
  if (!existsSync(root)) return [];
  return readdirSync(root).filter((name) => name.startsWith(prefix)).map((name) => join(root, name));
}

async function run() {
  const target = process.env.SMOKE_TARGET;
  const userDataDir = process.env.SMOKE_USER_DATA_DIR;
  assert.ok(target, "SMOKE_TARGET is required");
  assert.ok(userDataDir, "SMOKE_USER_DATA_DIR is required");

  const definitions = {
    tsugi: { id: "ShunsukeF.tsugi", commands: ["tsugi.handoff", "tsugi.split"] },
    eien: { id: "ShunsukeF.eien", commands: ["eien.start", "eien.stop", "eien.report", "eien.copySummary", "eien.reportCompatibility", "eien.review", "eien.restoreCheckpoint"] },
    "ne-memory": { id: "ShunsukeF.ne-memory", commands: ["ne.measure", "ne.analyze", "ne.undo"] },
    chizu: { id: "ShunsukeF.chizu-mcp", commands: ["chizu.showStatus"] },
    fastmd: { id: "ShunsukeF.fastmd", commands: ["fastmd.open", "fastmd.openSource"] },
    "block-move": { id: "ShunsukeF.block-move", commands: ["block-move.open", "block-move.openSource", "block-move.moveUp", "block-move.moveDown"] },
    shintoghi: { id: "ShunsukeF.shintoghi", commands: ["agentGuardians.showStatus", "agentGuardians.code.scanDocument", "agentGuardians.secret.auditWorkspace", "agentGuardians.reasoning.scan", "agentGuardians.decision.openMonitor"] },
    "mem-presser": { id: "ShunsukeF.mem-presser", commands: ["mempressor.compress", "mempressor.refresh", "mempressor.showStatus"] },
  };
  const definition = definitions[target];
  assert.ok(definition, `unknown target: ${target}`);

  if (target === "shintoghi") console.log("Agent Guardians smoke: extension lookup");
  const extension = vscode.extensions.getExtension(definition.id);
  assert.ok(extension, `${definition.id} was not discovered`);
  await extension.activate();
  if (target === "shintoghi") console.log("Agent Guardians smoke: extension activated");
  const commands = await vscode.commands.getCommands(true);
  for (const command of definition.commands) assert.ok(commands.includes(command), `${command} was not registered`);
  if (target === "shintoghi") console.log("Agent Guardians smoke: commands registered");

  await delay(500);
  if (target === "fastmd") {
    const extensionRoot = extension.extensionUri.fsPath;
    for (const file of ["extension.js", "webview.js", "webview.css", join("wasm", "fastmd_core.wasm")]) {
      assert.ok(existsSync(join(extensionRoot, "dist", file)), `Fastmd is missing ${file}`);
    }
    const workspacePath = vscode.workspace.workspaceFolders?.[0]?.uri;
    assert.ok(workspacePath, "Fastmd smoke workspace was not opened");
    const markdownUri = vscode.Uri.joinPath(workspacePath, "fastmd-smoke.md");
    await vscode.workspace.fs.writeFile(markdownUri, Buffer.from("# Fastmd\n\nSmoke test.\n", "utf8"));
    await vscode.commands.executeCommand("fastmd.open", markdownUri);
    await delay(1000);
    const tabs = vscode.window.tabGroups.all.flatMap((group) => group.tabs);
    assert.ok(tabs.some((tab) => tab.input instanceof vscode.TabInputCustom && tab.input.viewType === "fastmd.editor"), "Fastmd custom editor did not open");
    return;
  }
  if (target === "block-move") {
    const extensionRoot = extension.extensionUri.fsPath;
    for (const file of ["extension.js", "webview.js", "webview.css"]) {
      assert.ok(existsSync(join(extensionRoot, "dist", file)), `Block Move is missing ${file}`);
    }
    const workspacePath = vscode.workspace.workspaceFolders?.[0]?.uri;
    assert.ok(workspacePath, "Block Move smoke workspace was not opened");
    const jsonUri = vscode.Uri.joinPath(workspacePath, "block-move-smoke.json");
    await vscode.workspace.fs.writeFile(jsonUri, Buffer.from('{\n  "items": [\n    { "name": "alpha" },\n    { "name": "beta" }\n  ]\n}\n', "utf8"));
    await vscode.commands.executeCommand("block-move.open", jsonUri);
    await delay(750);
    let tabs = vscode.window.tabGroups.all.flatMap((group) => group.tabs);
    assert.ok(tabs.some((tab) => tab.input instanceof vscode.TabInputCustom && tab.input.viewType === "blockMove.editor"), "Block Move custom editor did not open");
    await vscode.commands.executeCommand("block-move.openSource", jsonUri);
    await delay(300);
    assert.equal(vscode.window.activeTextEditor?.document.uri.toString(), jsonUri.toString());

    const document = await vscode.workspace.openTextDocument({
      language: "yaml",
      content: "items:\n  - name: alpha\n  # beta docs\n  - name: beta\n",
    });
    const editor = await vscode.window.showTextDocument(document);
    const offset = document.getText().indexOf("beta docs");
    editor.selection = new vscode.Selection(document.positionAt(offset), document.positionAt(offset));
    await vscode.commands.executeCommand("block-move.moveUp");
    await delay(100);
    assert.equal(document.getText(), "items:\n  # beta docs\n  - name: beta\n  - name: alpha\n");
    assert.equal(document.positionAt(document.offsetAt(editor.selection.active)).isEqual(editor.selection.active), true);
    return;
  }
  if (target === "shintoghi") {
    const extensionRoot = extension.extensionUri.fsPath;
    for (const file of ["extension.js", "secret-guard-mcp-server.js"]) {
      assert.ok(existsSync(join(extensionRoot, "dist", file)), `Agent Guardians is missing ${file}`);
    }
    await vscode.commands.executeCommand("agentGuardians.secret.auditWorkspace");
    console.log("Agent Guardians smoke: Secret Guard audit completed");
    await delay(300);
    return;
  }
  if (target === "mem-presser") {
    const extensionRoot = extension.extensionUri.fsPath;
    assert.ok(existsSync(join(extensionRoot, "bin", "mem-presser-win32-x64.exe")), "Mempressor is missing the x64 native binary");
    await vscode.commands.executeCommand("mempressor.refresh");
    await delay(500);
    return;
  }
  if (target === "chizu") {
    const extensionRoot = extension.extensionUri.fsPath;
    for (const file of ["tree-sitter.wasm", "tree-sitter-typescript.wasm", "tree-sitter-tsx.wasm", "tree-sitter-javascript.wasm", "tree-sitter-python.wasm", "tree-sitter-c_sharp.wasm"]) {
      assert.ok(existsSync(join(extensionRoot, "dist", "wasm", file)), `Chizu is missing ${file}`);
    }
    return;
  }
  await installSessionFixtures(userDataDir);

  if (target === "tsugi") {
    await vscode.commands.executeCommand("tsugi.handoff", "one");
    const globalStorage = join(userDataDir, "User", "globalStorage", definition.id);
    const files = storageFiles(globalStorage, "handoff-");
    assert.ok(files.length > 0, "Tsugi did not save a handoff file");
    const handoff = readFileSync(files[0], "utf8");
    assert.match(handoff, /チャットA: 認証画面を完成させる/);
    assert.doesNotMatch(handoff, /チャットB: 帳票出力だけ直す/);
  } else if (target === "eien") {
    await vscode.commands.executeCommand("eien.report");
    const document = vscode.window.activeTextEditor?.document;
    assert.equal(document?.fileName.split(/[\\/]/).at(-1), "morning-report.md");
  } else {
    await vscode.commands.executeCommand("ne.measure");
  }
}

module.exports = { run };
