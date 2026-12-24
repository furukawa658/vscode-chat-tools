import * as vscode from "vscode";
import { readFile, mkdir, writeFile, rename } from "node:fs/promises";
import { basename, join, relative } from "node:path";
import { extractSourcesWithAst } from "./ast";
import {
  detectDrift,
  driftSummary,
  emptyDocument,
  extractFile,
  mergeDrift,
  mergeObservedDrifts,
  narrativeFromMarkdown,
  resolveWorkspaceOutputPath,
  renderDriftReport,
  renderIndexMarkdown,
  renderUnitMarkdown,
} from "./core";
import type { DriftItem, ExtractedUnit, SpecIrDocument } from "./types";

interface McpProviderApi {
  registerMcpServerDefinitionProvider(id: string, provider: object): vscode.Disposable;
}

const supportedLanguages = new Set(["csharp", "typescript", "typescriptreact", "sql"]);

function workspaceRoot(): string | undefined {
  return vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
}

function relativeFile(root: string, filePath: string): string {
  return relative(root, filePath).replaceAll("\\", "/");
}

function isSpecIr(value: unknown): value is SpecIrDocument {
  if (!value || typeof value !== "object") return false;
  const document = value as Partial<SpecIrDocument>;
  return document.schemaVersion === "1.0.0" && typeof document.projectName === "string" && typeof document.updatedAt === "string" && !!document.units && typeof document.units === "object" && Array.isArray(document.revisionHistory);
}

async function loadIr(root: string): Promise<SpecIrDocument> {
  const filePath = join(root, ".shitatame", "spec-ir.json");
  try {
    const value = JSON.parse(await readFile(filePath, "utf8")) as unknown;
    if (isSpecIr(value)) return value;
    await writeFile(`${filePath}.invalid`, JSON.stringify(value, null, 2), "utf8");
    void vscode.window.showWarningMessage("CodeSpec Sync found an invalid spec-ir.json. It was preserved as spec-ir.json.invalid; bootstrap is required.");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
  return emptyDocument(basename(root));
}

async function saveIr(root: string, document: SpecIrDocument): Promise<void> {
  const directory = join(root, ".shitatame");
  await mkdir(directory, { recursive: true });
  const temporary = join(directory, "spec-ir.json.tmp");
  const destination = join(directory, "spec-ir.json");
  await writeFile(temporary, `${JSON.stringify(document, null, 2)}\n`, "utf8");
  await rename(temporary, destination);
}

async function extractWorkspace(root: string, parserRoot: string, uris?: vscode.Uri[]): Promise<ExtractedUnit[]> {
  const targetUris = uris ?? await vscode.workspace.findFiles("**/*.{cs,ts,tsx,sql}", "**/{node_modules,bin,obj,.git,dist}/**");
  const sourceMap = new Map<string, { filePath: string; code: string }>();
  let validatorChanged = false;
  for (const uri of targetUris) {
    const document = await vscode.workspace.openTextDocument(uri);
    const filePath = relativeFile(root, uri.fsPath);
    sourceMap.set(filePath, { filePath, code: document.getText() });
    if (/\.cs$/i.test(filePath) && /AbstractValidator\s*</.test(document.getText())) validatorChanged = true;
  }
  let emitCSharpUnitFiles: string[] | undefined;
  if (uris?.some((uri) => uri.fsPath.toLowerCase().endsWith(".cs"))) {
    const csharpUris = await vscode.workspace.findFiles("**/*.cs", "**/{node_modules,bin,obj,.git,dist}/**");
    for (const uri of csharpUris) {
      const filePath = relativeFile(root, uri.fsPath);
      if (sourceMap.has(filePath)) continue;
      sourceMap.set(filePath, { filePath, code: (await vscode.workspace.openTextDocument(uri)).getText() });
    }
    emitCSharpUnitFiles = validatorChanged ? undefined : targetUris.filter((uri) => /\.cs$/i.test(uri.fsPath)).map((uri) => relativeFile(root, uri.fsPath));
  }
  return extractSourcesWithAst([...sourceMap.values()], parserRoot, { emitCSharpUnitFiles });
}

function unitNarrativeFromMarkdown(markdown: string, fallback: { businessPurpose: string; operationalNotes: string }) {
  return narrativeFromMarkdown(markdown, fallback);
}

async function writeUnit(root: string, document: SpecIrDocument, drift: DriftItem): Promise<void> {
  const docsDirectory = resolveWorkspaceOutputPath(root, vscode.workspace.getConfiguration("shitatame").get<string>("docsDirectory", "docs/basic-design"));
  const filePath = join(docsDirectory, `${drift.unitId}.md`);
  if (drift.driftType === "deleted_unit") {
    const tombstone = `# Removed: ${drift.title} (${drift.unitId})\n\nRemoved from source on ${new Date().toISOString().slice(0, 10)}.\n`;
    await mkdir(docsDirectory, { recursive: true });
    await writeFile(filePath, tombstone, "utf8");
    return;
  }
  const unit = document.units[drift.unitId];
  if (!unit) return;
  try {
    const existing = await readFile(filePath, "utf8");
    unit.narrative = unitNarrativeFromMarkdown(existing, unit.narrative);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
  await mkdir(docsDirectory, { recursive: true });
  await writeFile(filePath, renderUnitMarkdown(unit, document.revisionHistory.filter((entry) => entry.unitId === unit.unitId)), "utf8");
}

async function summarizeDriftsWithLanguageModel(drifts: DriftItem[]): Promise<Map<string, string>> {
  const summaries = new Map(drifts.map((drift) => [drift.unitId, driftSummary(drift)]));
  if (drifts.length === 0 || !vscode.workspace.getConfiguration("shitatame").get<boolean>("useLanguageModelSummaries", true)) return summaries;
  try {
    const [model] = await vscode.lm.selectChatModels({ vendor: "copilot" });
    if (!model) return summaries;
    const source = drifts.map((drift) => `${drift.unitId}\t${drift.title}\t${formatDrift(drift)}`).join("\n");
    const prompt = [
      "Summarize each basic-design drift below for a Japanese revision history.",
      "Return one line per input using exactly: unitId<TAB>40文字以内の日本語体言止め.",
      "Do not invent business meaning. Use only the supplied facts.",
      source,
    ].join("\n");
    const response = await model.sendRequest([vscode.LanguageModelChatMessage.User(prompt)], {}, new vscode.CancellationTokenSource().token);
    let text = "";
    for await (const part of response.text) text += part;
    for (const line of text.split(/\r?\n/)) {
      const [unitId, summary] = line.split("\t", 2);
      if (unitId && summary && summaries.has(unitId.trim())) summaries.set(unitId.trim(), summary.trim());
    }
  } catch (error) {
    console.warn("CodeSpec Sync language-model summary unavailable", error);
  }
  return summaries;
}

async function applyDrifts(root: string, baseline: SpecIrDocument, drifts: DriftItem[], summaries = new Map<string, string>()): Promise<SpecIrDocument> {
  let document = baseline;
  const date = new Date().toISOString().slice(0, 10);
  for (const drift of drifts) {
    document = mergeDrift(document, drift);
    document = {
      ...document,
      revisionHistory: [{ date, unitId: drift.unitId, summary: summaries.get(drift.unitId) ?? driftSummary(drift) }, ...document.revisionHistory],
    };
    await writeUnit(root, document, drift);
  }
  await saveIr(root, document);
  return document;
}

async function writeAll(root: string, document: SpecIrDocument): Promise<void> {
  const docsDirectory = resolveWorkspaceOutputPath(root, vscode.workspace.getConfiguration("shitatame").get<string>("docsDirectory", "docs/basic-design"));
  await mkdir(docsDirectory, { recursive: true });
  for (const unit of Object.values(document.units)) {
    const filePath = join(docsDirectory, `${unit.unitId}.md`);
    try {
      unit.narrative = unitNarrativeFromMarkdown(await readFile(filePath, "utf8"), unit.narrative);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
    await writeFile(filePath, renderUnitMarkdown(unit, document.revisionHistory.filter((entry) => entry.unitId === unit.unitId)), "utf8");
  }
  await writeFile(join(docsDirectory, "INDEX.md"), renderIndexMarkdown(document), "utf8");
  await writeFile(join(docsDirectory, "shitatame-delivery-bundle.json"), `${JSON.stringify(document, null, 2)}\n`, "utf8");
}

function formatDrift(drift: DriftItem): string {
  const fields = drift.fieldDiffs.map((item) => `${item.physicalName}: ${item.details}`);
  const rules = drift.ruleDiffs.map((item) => `${item.ruleId}: ${item.details}`);
  return [...fields, ...rules, ...(drift.endpointDiff ? [drift.endpointDiff.details] : [])].join("; ") || driftSummary(drift);
}

class ShitatameCodeLensProvider implements vscode.CodeLensProvider {
  private readonly emitter = new vscode.EventEmitter<void>();
  readonly onDidChangeCodeLenses = this.emitter.event;
  private drifts: DriftItem[] = [];

  update(drifts: DriftItem[]): void {
    this.drifts = drifts;
    this.emitter.fire();
  }

  provideCodeLenses(document: vscode.TextDocument): vscode.CodeLens[] {
    const normalized = document.uri.fsPath.replaceAll("\\", "/");
    return this.drifts
      .filter((drift) => drift.sourceFiles.some((file) => normalized.endsWith(file)))
      .map((drift) => new vscode.CodeLens(new vscode.Range(0, 0, 0, 0), {
        title: `$(sync) CodeSpec Sync: Sync ${drift.unitId}`,
        command: "shitatame.syncDrift",
        arguments: [drift.unitId],
      }));
  }
}

export function activate(context: vscode.ExtensionContext) {
  const root = workspaceRoot();
  const status = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 98);
  const diagnostics = vscode.languages.createDiagnosticCollection("shitatame");
  const codeLens = new ShitatameCodeLensProvider();
  let currentDrifts: DriftItem[] = [];
  let timer: NodeJS.Timeout | undefined;
  const pendingUris = new Map<string, vscode.Uri>();

  if (!root) {
    status.text = "$(book) No workspace";
    status.show();
    context.subscriptions.push(status);
    return;
  }
  if ((vscode.workspace.workspaceFolders?.length ?? 0) > 1) {
    void vscode.window.showWarningMessage(`CodeSpec Sync manages one root per VS Code window and will use ${vscode.workspace.workspaceFolders?.[0]?.name ?? root} only.`);
  }

  const showDrifts = (drifts: DriftItem[]) => {
    currentDrifts = drifts;
    codeLens.update(drifts);
    diagnostics.clear();
    const byFile = new Map<string, vscode.Diagnostic[]>();
    for (const drift of drifts) {
      const file = drift.sourceFiles[0];
      if (!file) continue;
      const items = byFile.get(file) ?? [];
      items.push(new vscode.Diagnostic(
        new vscode.Range(0, 0, 0, 1),
        `[CodeSpec Sync] ${formatDrift(drift)}`,
        vscode.DiagnosticSeverity.Information,
      ));
      byFile.set(file, items);
    }
    for (const [file, items] of byFile) diagnostics.set(vscode.Uri.file(join(root, file)), items);
    status.text = drifts.length === 0 ? "$(book) Synced" : `$(warning) ${drifts.length} drift${drifts.length === 1 ? "" : "s"}`;
    status.tooltip = drifts.length === 0 ? "Basic design and code are synchronized" : drifts.map(formatDrift).join("\n");
    status.show();
  };

  const runCheck = async (uris?: vscode.Uri[], fullScan = false) => {
    const baseline = await loadIr(root);
    const extracted = await extractWorkspace(root, parserRoot, uris);
    const touchedFiles = uris?.map((uri) => relativeFile(root, uri.fsPath));
    const observed = detectDrift(baseline, extracted, { fullScan, touchedFiles });
    showDrifts(fullScan ? observed : mergeObservedDrifts(currentDrifts, observed, touchedFiles ?? []));
    return { baseline, drifts: currentDrifts };
  };

  const mcp = vscode.lm as unknown as McpProviderApi;
  const Definition = (vscode as unknown as { McpStdioServerDefinition: new (label: string, command: string, args?: string[], env?: Record<string, string | number | null>) => unknown }).McpStdioServerDefinition;
  const extensionRoot = context.extensionUri.fsPath;
  const serverPath = join(extensionRoot, "dist", "mcp-server.js");
  const parserRoot = join(extensionRoot, "dist", "parsers");
  context.subscriptions.push(mcp.registerMcpServerDefinitionProvider("shunsukef.shitatame", {
    provideMcpServerDefinitions: () => [new Definition(
      "CodeSpec Sync",
      process.execPath,
      [serverPath, "--workspace", root, "--parser-root", parserRoot, "--docs-directory", vscode.workspace.getConfiguration("shitatame").get<string>("docsDirectory", "docs/basic-design")],
      { ELECTRON_RUN_AS_NODE: "1" },
    )],
  }));

  context.subscriptions.push(
    status,
    diagnostics,
    vscode.languages.registerCodeLensProvider([{ language: "csharp" }, { language: "typescript" }, { language: "typescriptreact" }, { language: "sql" }], codeLens),
    vscode.commands.registerCommand("shitatame.checkDrift", async () => runCheck(undefined, true)),
    vscode.commands.registerCommand("shitatame.copyDriftReport", async () => {
      const { drifts } = await runCheck(undefined, true);
      await vscode.env.clipboard.writeText(renderDriftReport(drifts));
      void vscode.window.showInformationMessage(`CodeSpec Sync: copied ${drifts.length} design drift${drifts.length === 1 ? "" : "s"} as PR-ready Markdown.`);
    }),
    vscode.commands.registerCommand("shitatame.bootstrap", async () => {
      await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: "CodeSpec Sync: Bootstrapping basic design" }, async () => {
        const baseline = await loadIr(root);
        const units = await extractWorkspace(root, parserRoot);
        const drifts = detectDrift(baseline, units, { fullScan: true });
        const summaries = await summarizeDriftsWithLanguageModel(drifts);
        const document = await applyDrifts(root, baseline, drifts, summaries);
        await writeAll(root, document);
        await runCheck(undefined, true);
      });
      void vscode.window.showInformationMessage("CodeSpec Sync: basic design baseline created.");
    }),
    vscode.commands.registerCommand("shitatame.syncDrift", async (unitId?: string) => {
      const targets = unitId ? currentDrifts.filter((drift) => drift.unitId === unitId) : currentDrifts;
      if (targets.length === 0) {
        void vscode.window.showInformationMessage("CodeSpec Sync: no design drift to synchronize.");
        return;
      }
      const baseline = await loadIr(root);
      const summaries = await summarizeDriftsWithLanguageModel(targets);
      await applyDrifts(root, baseline, targets, summaries);
      await runCheck(undefined, true);
    }),
    vscode.commands.registerCommand("shitatame.exportFull", async () => {
      await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: "CodeSpec Sync: Exporting full basic design" }, async () => {
        const baseline = await loadIr(root);
        const units = await extractWorkspace(root, parserRoot);
        const drifts = detectDrift(baseline, units, { fullScan: true });
        const summaries = await summarizeDriftsWithLanguageModel(drifts);
        const document = await applyDrifts(root, baseline, drifts, summaries);
        await writeAll(root, document);
        await runCheck(undefined, true);
      });
      void vscode.window.showInformationMessage("CodeSpec Sync: full basic design export completed.");
    }),
    vscode.commands.registerCommand("shitatame.showMenu", async () => {
      const choices = [
        ...(currentDrifts.length > 0 ? [{ label: `$(sync) Sync ${currentDrifts.length} design drift(s)`, command: "shitatame.syncDrift" }] : []),
        { label: "$(clippy) Copy PR drift report", command: "shitatame.copyDriftReport" },
        { label: "$(search) Check all design drift", command: "shitatame.checkDrift" },
        { label: "$(export) Export full basic design", command: "shitatame.exportFull" },
      ];
      const selection = await vscode.window.showQuickPick(choices, { placeHolder: "CodeSpec Sync" });
      if (selection) await vscode.commands.executeCommand(selection.command);
    }),
    vscode.workspace.onDidDeleteFiles(() => {
      void runCheck(undefined, true).catch((error) => {
        console.error("CodeSpec Sync delete check failed", error);
        void vscode.window.showErrorMessage(`CodeSpec Sync delete check failed: ${String(error)}`);
      });
    }),
    vscode.workspace.onDidSaveTextDocument((document) => {
      if (!supportedLanguages.has(document.languageId)) return;
      if (!vscode.workspace.getConfiguration("shitatame").get<boolean>("autoDetectOnSave", true)) return;
      pendingUris.set(document.uri.toString(), document.uri);
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        const uris = [...pendingUris.values()];
        pendingUris.clear();
        void runCheck(uris, false).catch((error) => {
          console.error("CodeSpec Sync drift check failed", error);
          void vscode.window.showErrorMessage(`CodeSpec Sync drift check failed: ${String(error)}`);
        });
      }, 500);
    }),
    { dispose: () => { if (timer) clearTimeout(timer); pendingUris.clear(); } },
  );
  status.command = "shitatame.showMenu";
  void runCheck(undefined, true);
}

export function deactivate() {}
