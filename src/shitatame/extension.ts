import * as vscode from "vscode";
import { readFile, mkdir, writeFile, rename } from "node:fs/promises";
import { basename, join, relative } from "node:path";
import {
  detectDrift,
  driftSummary,
  emptyDocument,
  extractFile,
  mergeDrift,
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
    void vscode.window.showWarningMessage("Shitatame found an invalid spec-ir.json. It was preserved as spec-ir.json.invalid; bootstrap is required.");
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

async function extractWorkspace(root: string, uris?: vscode.Uri[]): Promise<ExtractedUnit[]> {
  const targetUris = uris ?? await vscode.workspace.findFiles("**/*.{cs,ts,tsx,sql}", "**/{node_modules,bin,obj,.git,dist}/**");
  const units: ExtractedUnit[] = [];
  for (const uri of targetUris) {
    const document = await vscode.workspace.openTextDocument(uri);
    units.push(...extractFile(relativeFile(root, uri.fsPath), document.getText()));
  }
  return units;
}

function unitNarrativeFromMarkdown(markdown: string, fallback: { businessPurpose: string; operationalNotes: string }) {
  const purpose = markdown.match(/<!-- shitatame:purpose:start -->([\s\S]*?)<!-- shitatame:purpose:end -->/)?.[1].trim();
  const notes = markdown.match(/<!-- shitatame:notes:start -->([\s\S]*?)<!-- shitatame:notes:end -->/)?.[1].trim();
  return { businessPurpose: purpose ?? fallback.businessPurpose, operationalNotes: notes ?? fallback.operationalNotes };
}

async function writeUnit(root: string, document: SpecIrDocument, drift: DriftItem): Promise<void> {
  const docsDirectory = vscode.workspace.getConfiguration("shitatame").get<string>("docsDirectory", "docs/basic-design");
  const filePath = join(root, docsDirectory, `${drift.unitId}.md`);
  if (drift.driftType === "deleted_unit") {
    const tombstone = `# Removed: ${drift.title} (${drift.unitId})\n\nRemoved from source on ${new Date().toISOString().slice(0, 10)}.\n`;
    await mkdir(join(root, docsDirectory), { recursive: true });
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
  await mkdir(join(root, docsDirectory), { recursive: true });
  await writeFile(filePath, renderUnitMarkdown(unit, document.revisionHistory.filter((entry) => entry.unitId === unit.unitId)), "utf8");
}

async function applyDrifts(root: string, baseline: SpecIrDocument, drifts: DriftItem[]): Promise<SpecIrDocument> {
  let document = baseline;
  const date = new Date().toISOString().slice(0, 10);
  for (const drift of drifts) {
    document = mergeDrift(document, drift);
    document = {
      ...document,
      revisionHistory: [{ date, unitId: drift.unitId, summary: driftSummary(drift) }, ...document.revisionHistory],
    };
    await writeUnit(root, document, drift);
  }
  await saveIr(root, document);
  return document;
}

async function writeAll(root: string, document: SpecIrDocument): Promise<void> {
  const docsDirectory = vscode.workspace.getConfiguration("shitatame").get<string>("docsDirectory", "docs/basic-design");
  await mkdir(join(root, docsDirectory), { recursive: true });
  for (const unit of Object.values(document.units)) {
    const filePath = join(root, docsDirectory, `${unit.unitId}.md`);
    try {
      unit.narrative = unitNarrativeFromMarkdown(await readFile(filePath, "utf8"), unit.narrative);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
    await writeFile(filePath, renderUnitMarkdown(unit, document.revisionHistory.filter((entry) => entry.unitId === unit.unitId)), "utf8");
  }
  await writeFile(join(root, docsDirectory, "INDEX.md"), renderIndexMarkdown(document), "utf8");
  await writeFile(join(root, docsDirectory, "shitatame-delivery-bundle.json"), `${JSON.stringify(document, null, 2)}\n`, "utf8");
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
        title: `$(sync) Shitatame: Sync ${drift.unitId}`,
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

  if (!root) {
    status.text = "$(book) Shitatame: No workspace";
    status.show();
    context.subscriptions.push(status);
    return;
  }

  const showDrifts = (drifts: DriftItem[]) => {
    currentDrifts = drifts;
    codeLens.update(drifts);
    diagnostics.clear();
    for (const drift of drifts) {
      const file = drift.sourceFiles[0];
      if (!file) continue;
      diagnostics.set(vscode.Uri.file(join(root, file)), [new vscode.Diagnostic(
        new vscode.Range(0, 0, 0, 1),
        `[Shitatame] ${formatDrift(drift)}`,
        vscode.DiagnosticSeverity.Information,
      )]);
    }
    status.text = drifts.length === 0 ? "$(book) Shitatame: Synced" : `$(warning) Shitatame: ${drifts.length} drift${drifts.length === 1 ? "" : "s"}`;
    status.tooltip = drifts.length === 0 ? "Basic design and code are synchronized" : drifts.map(formatDrift).join("\n");
    status.show();
  };

  const runCheck = async (uris?: vscode.Uri[], fullScan = false) => {
    const baseline = await loadIr(root);
    const extracted = await extractWorkspace(root, uris);
    showDrifts(detectDrift(baseline, extracted, { fullScan, touchedFiles: uris?.map((uri) => relativeFile(root, uri.fsPath)) }));
    return { baseline, drifts: currentDrifts };
  };

  const mcp = vscode.lm as unknown as McpProviderApi;
  const Definition = (vscode as unknown as { McpStdioServerDefinition: new (label: string, command: string, args?: string[], env?: Record<string, string | number | null>) => unknown }).McpStdioServerDefinition;
  const serverPath = join(context.extensionUri.fsPath, "dist", "mcp-server.js");
  context.subscriptions.push(mcp.registerMcpServerDefinitionProvider("shunsukef.shitatame", {
    provideMcpServerDefinitions: () => [new Definition("Shitatame Basic Design Sync", process.execPath, [serverPath, "--workspace", root], { ELECTRON_RUN_AS_NODE: "1" })],
  }));

  context.subscriptions.push(
    status,
    diagnostics,
    vscode.languages.registerCodeLensProvider([{ language: "csharp" }, { language: "typescript" }, { language: "typescriptreact" }, { language: "sql" }], codeLens),
    vscode.commands.registerCommand("shitatame.checkDrift", async () => runCheck(undefined, true)),
    vscode.commands.registerCommand("shitatame.bootstrap", async () => {
      await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: "Shitatame: Bootstrapping basic design" }, async () => {
        const baseline = await loadIr(root);
        const units = await extractWorkspace(root);
        const drifts = detectDrift(baseline, units, { fullScan: true });
        const document = await applyDrifts(root, baseline, drifts);
        await writeAll(root, document);
        await runCheck(undefined, true);
      });
      void vscode.window.showInformationMessage("Shitatame: basic design baseline created.");
    }),
    vscode.commands.registerCommand("shitatame.syncDrift", async (unitId?: string) => {
      const targets = unitId ? currentDrifts.filter((drift) => drift.unitId === unitId) : currentDrifts;
      if (targets.length === 0) {
        void vscode.window.showInformationMessage("Shitatame: no design drift to synchronize.");
        return;
      }
      const baseline = await loadIr(root);
      await applyDrifts(root, baseline, targets);
      await runCheck(undefined, true);
    }),
    vscode.commands.registerCommand("shitatame.exportFull", async () => {
      await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: "Shitatame: Exporting full basic design" }, async () => {
        const baseline = await loadIr(root);
        const units = await extractWorkspace(root);
        const drifts = detectDrift(baseline, units, { fullScan: true });
        const document = await applyDrifts(root, baseline, drifts);
        await writeAll(root, document);
        await runCheck(undefined, true);
      });
      void vscode.window.showInformationMessage("Shitatame: full basic design export completed.");
    }),
    vscode.commands.registerCommand("shitatame.showMenu", async () => {
      const choices = [
        ...(currentDrifts.length > 0 ? [{ label: `$(sync) Sync ${currentDrifts.length} design drift(s)`, command: "shitatame.syncDrift" }] : []),
        { label: "$(search) Check all design drift", command: "shitatame.checkDrift" },
        { label: "$(export) Export full basic design", command: "shitatame.exportFull" },
      ];
      const selection = await vscode.window.showQuickPick(choices, { placeHolder: "Shitatame" });
      if (selection) await vscode.commands.executeCommand(selection.command);
    }),
    vscode.workspace.onDidSaveTextDocument((document) => {
      if (!supportedLanguages.has(document.languageId)) return;
      if (!vscode.workspace.getConfiguration("shitatame").get<boolean>("autoDetectOnSave", true)) return;
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => void runCheck([document.uri], false), 500);
    }),
    { dispose: () => { if (timer) clearTimeout(timer); } },
  );
  status.command = "shitatame.showMenu";
  void runCheck(undefined, true);
}

export function deactivate() {}
