import * as vscode from "vscode";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { classifyCoverage, coverageLabel, CoverageResult } from "./coverage";
import { extractCSharpBoundaryPoints } from "./contracts";
import { verifyFourTier } from "./workspace";
import { BoundaryPoint, boundaryMarkdown, extractBoundaryPoints } from "./extractor";
import { mapWithConcurrency } from "./concurrency";
import { createKeyedDebouncer } from "./debounce";
import { analyzePruning } from "./pruner";
import { runFocusedDotnetTest, runFocusedVitest } from "./runner";
import { boundaryScaffold } from "./scaffold";
import { isIgnoredYubisashiPath } from "./path-filter";

interface CachedBoundaries {
  version: number;
  points: BoundaryPoint[];
  coverage: Map<number, CoverageResult>;
}

interface McpProviderApi {
  registerMcpServerDefinitionProvider(id: string, provider: object): vscode.Disposable;
}

export interface BoundaryGuardActivationOptions {
  integrated?: boolean;
  updateStatus?: (level: "ready" | "warning" | "error" | "disabled", detail: string) => void;
}

interface BoundaryGuardRuntimeOptions {
  integrated: boolean;
  productLabel: string;
  commandPrefix: string;
  configurationSection: string;
  diagnosticCode: string;
  providerId: string;
  mcpLabel: string;
  mcpServerFileName: string;
  updateStatus?: BoundaryGuardActivationOptions["updateStatus"];
}

function runtimeOptions(options: BoundaryGuardActivationOptions): BoundaryGuardRuntimeOptions {
  const integrated = options.integrated === true;
  return integrated ? {
    integrated: true,
    productLabel: "Boundary Guard",
    commandPrefix: "agentGuardians.boundary",
    configurationSection: "agentGuardians.boundary",
    diagnosticCode: "agent-guardians-boundary",
    providerId: "agent-guardians.boundary",
    mcpLabel: "Boundary Guard",
    mcpServerFileName: "boundary-guard-mcp-server.js",
    updateStatus: options.updateStatus,
  } : {
    integrated: false,
    productLabel: "Yubisashi",
    commandPrefix: "yubisashi",
    configurationSection: "yubisashi",
    diagnosticCode: "yubisashi-boundary",
    providerId: "shunsukef.yubisashi-mcp",
    mcpLabel: "Yubisashi MCP",
    mcpServerFileName: "mcp-server.js",
    updateStatus: options.updateStatus,
  };
}

function rangeFor(document: vscode.TextDocument, point: BoundaryPoint): vscode.Range | undefined {
  const documentLength = document.getText().length;
  if (point.start < 0 || point.end < point.start || point.end > documentLength) return undefined;
  return new vscode.Range(document.positionAt(point.start), document.positionAt(point.end));
}

function boundaryDiagnostic(document: vscode.TextDocument, result: CoverageResult, options: BoundaryGuardRuntimeOptions): vscode.Diagnostic | undefined {
  const point = result.point;
  const range = rangeFor(document, point);
  if (!range) return undefined;
  const diagnostic = new vscode.Diagnostic(range, `${coverageLabel(result)}; ${result.uncovered.map((candidate) => candidate.value).join(", ")}`, result.complete ? vscode.DiagnosticSeverity.Information : vscode.DiagnosticSeverity.Warning);
  diagnostic.code = options.diagnosticCode;
  diagnostic.source = options.productLabel;
  diagnostic.relatedInformation = point.candidates.map((candidate) => new vscode.DiagnosticRelatedInformation(new vscode.Location(document.uri, range), `${candidate.value}: ${candidate.valid ? "valid" : "invalid"}, ${result.covered.includes(candidate) ? "covered" : "uncovered"} (${candidate.reason})`));
  return diagnostic;
}

function pointFor(cache: Map<string, CachedBoundaries>, document: vscode.TextDocument, start: number, version: number): BoundaryPoint | undefined {
  const cached = cache.get(document.uri.toString());
  return cached?.version === document.version && cached.version === version ? cached.points.find((point) => point.start === start) : undefined;
}

class BoundaryCodeActionProvider implements vscode.CodeActionProvider {
  constructor(private readonly cache: Map<string, CachedBoundaries>, private readonly options: BoundaryGuardRuntimeOptions) {}
  provideCodeActions(document: vscode.TextDocument, _range: vscode.Range, context: vscode.CodeActionContext): vscode.CodeAction[] {
    const cached = this.cache.get(document.uri.toString());
    if (!cached || cached.version !== document.version) return [];
    return context.diagnostics.filter((diagnostic) => diagnostic.code === this.options.diagnosticCode).flatMap((diagnostic) => {
      const point = cached.points.find((candidate) => rangeFor(document, candidate)?.intersection(diagnostic.range));
      if (!point) return [];
      const args = [document.uri.toString(), point.start, document.version];
      const copy = new vscode.CodeAction(`${this.options.productLabel}: Copy Vitest scaffold`, vscode.CodeActionKind.QuickFix);
      copy.command = { command: `${this.options.commandPrefix}.copyBoundaryScaffold`, title: copy.title, arguments: args };
      copy.diagnostics = [diagnostic];
      const insert = new vscode.CodeAction(`${this.options.productLabel}: Insert Vitest scaffold`, vscode.CodeActionKind.QuickFix);
      insert.command = { command: `${this.options.commandPrefix}.insertBoundaryScaffold`, title: insert.title, arguments: args };
      insert.diagnostics = [diagnostic];
      return [copy, insert];
    });
  }
}

class BoundaryHoverProvider implements vscode.HoverProvider {
  constructor(private readonly cache: Map<string, CachedBoundaries>) {}
  provideHover(document: vscode.TextDocument, position: vscode.Position): vscode.Hover | undefined {
    const cached = this.cache.get(document.uri.toString());
    if (!cached || cached.version !== document.version) return undefined;
    const point = cached.points.find((candidate) => rangeFor(document, candidate)?.contains(position));
    const range = point ? rangeFor(document, point) : undefined;
    if (!point || !range) return undefined;
    const coverage = cached.coverage.get(point.start);
    const markdown = new vscode.MarkdownString(boundaryMarkdown(point));
    if (coverage) markdown.appendMarkdown(`\n\n${coverageLabel(coverage)}`);
    markdown.isTrusted = false;
    return new vscode.Hover(markdown, range);
  }
}

class BoundaryCodeLensProvider implements vscode.CodeLensProvider {
  constructor(private readonly cache: Map<string, CachedBoundaries>, private readonly options: BoundaryGuardRuntimeOptions) {}
  provideCodeLenses(document: vscode.TextDocument): vscode.CodeLens[] {
    const cached = this.cache.get(document.uri.toString());
    if (!cached || cached.version !== document.version) return [];
    const lenses: vscode.CodeLens[] = [];
    for (const point of cached.points) {
      const range = rangeFor(document, point);
      const coverage = cached.coverage.get(point.start);
      if (!range || !coverage) continue;
      lenses.push(new vscode.CodeLens(range, { title: coverageLabel(coverage), command: coverage.complete ? `${this.options.commandPrefix}.scanDocument` : `${this.options.commandPrefix}.insertBoundaryScaffold`, arguments: coverage.complete ? [] : [document.uri.toString(), point.start, document.version] }));
    }
    return lenses;
  }
}

class PruningCodeLensProvider implements vscode.CodeLensProvider {
  private readonly cache = new WeakMap<vscode.TextDocument, { version: number; lenses: vscode.CodeLens[] }>();

  constructor(private readonly options: BoundaryGuardRuntimeOptions) {}

  provideCodeLenses(document: vscode.TextDocument): vscode.CodeLens[] {
    if (!/(?:\.(test|spec)\.[jt]sx?|Tests?\.cs)$/i.test(document.fileName)) return [];
    const cached = this.cache.get(document);
    if (cached?.version === document.version) return cached.lenses;
    const boundaries = new Set<string>();
    const lenses = analyzePruning(document.fileName, document.getText(), boundaries).map((finding) => new vscode.CodeLens(new vscode.Range(finding.line - 1, 0, finding.line - 1, 0), { title: `${this.options.productLabel}: ${finding.kind} — ${finding.reason}`, command: `${this.options.commandPrefix}.showPruningReason`, arguments: [finding] }));
    this.cache.set(document, { version: document.version, lenses });
    return lenses;
  }
}

export function activateBoundaryGuard(context: vscode.ExtensionContext, activationOptions: BoundaryGuardActivationOptions = {}) {
  const options = runtimeOptions(activationOptions);
  const diagnostics = vscode.languages.createDiagnosticCollection(options.configurationSection);
  const cache = new Map<string, CachedBoundaries>();
  const refreshGenerations = new Map<string, number>();
  const status = options.integrated ? undefined : vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 96);
  if (status) status.command = `${options.commandPrefix}.scanWorkspace`;
  const testTextCaches = new Map<string, Promise<Array<{ fileName: string; text: string }>>>();
  const yieldToExtensionHost = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

  const testTexts = async (document: vscode.TextDocument): Promise<Array<{ fileName: string; text: string }>> => {
    const max = vscode.workspace.getConfiguration(options.configurationSection, document.uri).get("maxTestFiles", 500);
    const folder = vscode.workspace.getWorkspaceFolder(document.uri);
    const cacheKey = `${folder?.uri.toString() ?? "workspace"}:${max}`;
    let cached = testTextCaches.get(cacheKey);
    if (!cached) {
      const typeScriptPattern = folder ? new vscode.RelativePattern(folder, "**/*.{test,spec}.{ts,tsx}") : "**/*.{test,spec}.{ts,tsx}";
      const cSharpPattern = folder ? new vscode.RelativePattern(folder, "**/*Tests.cs") : "**/*Tests.cs";
      cached = (async () => {
        const files = [...await vscode.workspace.findFiles(typeScriptPattern, "**/{node_modules,dist,out,.next,coverage}/**", max), ...await vscode.workspace.findFiles(cSharpPattern, "**/{bin,obj,dist,out}/**", max)];
        return mapWithConcurrency(files.slice(0, max), 4, async (uri) => ({ fileName: uri.fsPath, text: new TextDecoder().decode(await vscode.workspace.fs.readFile(uri)) }));
      })();
      cached.catch(() => testTextCaches.delete(cacheKey));
      testTextCaches.set(cacheKey, cached);
    }
    return cached;
  };
  const refresh = async (document: vscode.TextDocument) => {
    if (!["typescript", "typescriptreact", "csharp"].includes(document.languageId)) return;
    const key = document.uri.toString();
    const generation = (refreshGenerations.get(key) ?? 0) + 1;
    refreshGenerations.set(key, generation);
    const version = document.version;
    await yieldToExtensionHost();
    if (document.version !== version || document.isClosed || refreshGenerations.get(key) !== generation) return;
    const enabled = vscode.workspace.getConfiguration(options.configurationSection, document.uri).get("enabled", true);
    const points = enabled ? (document.languageId === "csharp" ? extractCSharpBoundaryPoints(document.getText(), document.fileName) : extractBoundaryPoints(document.fileName, document.getText())) : [];
    const texts = points.length > 0 ? await testTexts(document) : [];
    if (document.version !== version || document.isClosed || refreshGenerations.get(key) !== generation) return;
    const coverage = new Map<number, CoverageResult>();
    for (const [index, point] of points.entries()) {
      if (index % 20 === 0) {
        await yieldToExtensionHost();
        if (document.version !== version || document.isClosed || refreshGenerations.get(key) !== generation) return;
      }
      coverage.set(point.start, classifyCoverage(point, texts));
    }
    cache.set(document.uri.toString(), { version, points, coverage });
    diagnostics.set(document.uri, [...coverage.values()].map((result) => boundaryDiagnostic(document, result, options)).filter((item): item is vscode.Diagnostic => item !== undefined));
    const open = [...cache.values()];
    const gaps = open.reduce((sum, item) => sum + [...item.coverage.values()].filter((result) => !result.complete).length, 0);
    const detail = gaps === 1 ? "1 uncovered boundary" : `${gaps} uncovered boundaries`;
    options.updateStatus?.(gaps > 0 ? "warning" : "ready", detail);
    if (status) {
      status.text = `$(target) ${gaps} gaps`;
      status.tooltip = "Scan TypeScript/Zod boundary coverage across the workspace";
      status.show();
    }
  };
  const refreshSafely = async (document: vscode.TextDocument) => {
    try { await refresh(document); }
    catch (error) { console.error(`${options.productLabel} refresh failed`, error); }
  };
  const debouncedRefresh = createKeyedDebouncer((document: vscode.TextDocument) => refreshSafely(document), 300, 2);
  const invalidateTestTexts = () => testTextCaches.clear();
  const testChangeRefresh = createKeyedDebouncer(() => {
    invalidateTestTexts();
    for (const document of vscode.workspace.textDocuments) {
      const cached = cache.get(document.uri.toString());
      if (cached && cached.points.length > 0) debouncedRefresh.schedule(document.uri.toString(), document);
    }
  }, 300, 1);
  const refreshAfterTestChange = (uri: vscode.Uri) => {
    if (uri.scheme !== "file" || isIgnoredYubisashiPath(uri.fsPath)) return;
    testChangeRefresh.schedule("test-files", undefined);
  };
  const clear = (document: vscode.TextDocument) => {
    const key = document.uri.toString();
    debouncedRefresh.cancel(key);
    refreshGenerations.delete(key);
    cache.delete(key);
    diagnostics.delete(document.uri);
  };
  const testTypeScriptWatcher = vscode.workspace.createFileSystemWatcher("**/*.{test,spec}.{ts,tsx}");
  const testCSharpWatcher = vscode.workspace.createFileSystemWatcher("**/*Tests.cs");
  for (const watcher of [testTypeScriptWatcher, testCSharpWatcher]) {
    watcher.onDidCreate(refreshAfterTestChange);
    watcher.onDidChange(refreshAfterTestChange);
    watcher.onDidDelete(refreshAfterTestChange);
  }
  for (const document of vscode.workspace.textDocuments) debouncedRefresh.schedule(document.uri.toString(), document);

  const root = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
  const serverPath = join(context.extensionUri.fsPath, "dist", options.mcpServerFileName);
  if (root && existsSync(serverPath)) {
    const lm = vscode.lm as unknown as McpProviderApi;
    const Definition = (vscode as unknown as { McpStdioServerDefinition: new (label: string, command: string, args?: string[], env?: Record<string, string | number | null>, version?: string) => unknown }).McpStdioServerDefinition;
    context.subscriptions.push(lm.registerMcpServerDefinitionProvider(options.providerId, { provideMcpServerDefinitions: () => [new Definition(options.mcpLabel, process.execPath, [serverPath, "--workspace", root], { ELECTRON_RUN_AS_NODE: "1" }, String(context.extension.packageJSON.version))] }));
  }

  context.subscriptions.push(
    diagnostics, ...(status ? [status] : []), testTypeScriptWatcher, testCSharpWatcher,
    { dispose: () => { testChangeRefresh.dispose(); debouncedRefresh.dispose(); } },
    vscode.languages.registerHoverProvider([{ language: "typescript" }, { language: "typescriptreact" }, { language: "csharp" }], new BoundaryHoverProvider(cache)),
    vscode.languages.registerCodeActionsProvider([{ language: "typescript" }, { language: "typescriptreact" }, { language: "csharp" }], new BoundaryCodeActionProvider(cache, options), { providedCodeActionKinds: [vscode.CodeActionKind.QuickFix] }),
    vscode.languages.registerCodeLensProvider([{ language: "typescript" }, { language: "typescriptreact" }, { language: "csharp" }], new BoundaryCodeLensProvider(cache, options)),
    vscode.languages.registerCodeLensProvider([{ language: "typescript" }, { language: "typescriptreact" }, { language: "csharp" }], new PruningCodeLensProvider(options)),
    vscode.workspace.onDidOpenTextDocument((document) => debouncedRefresh.schedule(document.uri.toString(), document)),
    vscode.workspace.onDidChangeTextDocument((event) => debouncedRefresh.schedule(event.document.uri.toString(), event.document)),
    vscode.workspace.onDidCloseTextDocument(clear),
    vscode.workspace.onDidChangeConfiguration((event) => { if (event.affectsConfiguration(options.configurationSection)) { invalidateTestTexts(); for (const document of vscode.workspace.textDocuments) debouncedRefresh.schedule(document.uri.toString(), document); } }),
    vscode.commands.registerCommand(`${options.commandPrefix}.scanDocument`, async () => {
      const document = vscode.window.activeTextEditor?.document;
      if (!document || !["typescript", "typescriptreact", "csharp"].includes(document.languageId)) { await vscode.window.showInformationMessage("Open a TypeScript or C# document to scan boundary values."); return; }
      await refreshSafely(document);
      const count = cache.get(document.uri.toString())?.points.length ?? 0;
      await vscode.window.showInformationMessage(`${options.productLabel} found ${count} ${count === 1 ? "boundary" : "boundaries"}.`);
    }),
    vscode.commands.registerCommand(`${options.commandPrefix}.scanWorkspace`, async () => { invalidateTestTexts(); await Promise.all(vscode.workspace.textDocuments.map((document) => refreshSafely(document))); await vscode.window.showInformationMessage(`${options.productLabel} refreshed workspace boundary coverage.`); }),
    vscode.commands.registerCommand(`${options.commandPrefix}.copyBoundaryScaffold`, async (uri?: string, start?: number, version?: number) => {
      if (!uri || typeof start !== "number" || typeof version !== "number") return;
      const document = vscode.workspace.textDocuments.find((item) => item.uri.toString() === uri);
      const point = document ? pointFor(cache, document, start, version) : undefined;
      if (!point) { await vscode.window.showInformationMessage(`The boundary changed. Run the Quick Fix again after ${options.productLabel} refreshes.`); return; }
      await vscode.env.clipboard.writeText(boundaryScaffold(point));
      await vscode.window.showInformationMessage(`${options.productLabel} copied a Vitest boundary scaffold to the clipboard.`);
    }),
    vscode.commands.registerCommand(`${options.commandPrefix}.insertBoundaryScaffold`, async (uri?: string, start?: number, version?: number) => {
      if (!uri || typeof start !== "number" || typeof version !== "number") return;
      const source = vscode.workspace.textDocuments.find((item) => item.uri.toString() === uri);
      const point = source ? pointFor(cache, source, start, version) : undefined;
      if (!point) return;
      const testFiles = source?.languageId === "csharp"
        ? await vscode.workspace.findFiles("**/*Tests.cs", "**/{bin,obj}/**", 500)
        : await vscode.workspace.findFiles("**/*.{test,spec}.{ts,tsx}", "**/node_modules/**", 500);
      if (testFiles.length === 0) { await vscode.window.showInformationMessage("No matching test file was found. Create one, then retry."); return; }
      const selected = testFiles.length === 1 ? testFiles[0] : await vscode.window.showQuickPick(testFiles.map((uri) => ({ label: vscode.workspace.asRelativePath(uri), uri })), { placeHolder: "Select the Vitest test file" });
      if (!selected) return;
      const selectedUri = selected instanceof vscode.Uri ? selected : selected.uri;
      const document = await vscode.workspace.openTextDocument(selectedUri);
      const editor = await vscode.window.showTextDocument(document);
      const position = document.positionAt(document.getText().length);
      await editor.insertSnippet(new vscode.SnippetString(boundaryScaffold(point)), position);
    }),
    vscode.commands.registerCommand(`${options.commandPrefix}.runFocusedTest`, async () => {
      const editor = vscode.window.activeTextEditor;
      const folder = editor ? vscode.workspace.getWorkspaceFolder(editor.document.uri) : vscode.workspace.workspaceFolders?.[0];
      if (!editor || !folder || !/(?:\.(test|spec)\.[jt]sx?|Tests\.cs)$/i.test(editor.document.fileName)) { await vscode.window.showInformationMessage("Open a Vitest or xUnit test file first."); return; }
      const testName = await vscode.window.showInputBox({ prompt: "Exact test name or fully qualified name fragment", placeHolder: "handles boundary value" });
      if (!testName) return;
      const relativeFile = editor.document.fileName.slice(folder.uri.fsPath.length).replace(/^[/\\]/, "");
      let result;
      if (editor.document.languageId === "csharp") {
        const projects = await vscode.workspace.findFiles("**/*.csproj", "**/{bin,obj}/**", 100);
        if (projects.length === 0) { await vscode.window.showInformationMessage("No C# test project was found."); return; }
        const selected = projects.length === 1 ? projects[0] : await vscode.window.showQuickPick(projects.map((uri) => ({ label: vscode.workspace.asRelativePath(uri), uri })), { placeHolder: "Select the xUnit project" });
        if (!selected) return;
        const projectUri = selected instanceof vscode.Uri ? selected : selected.uri;
        const projectFile = projectUri.fsPath.slice(folder.uri.fsPath.length).replace(/^[/\\]/, "");
        result = await runFocusedDotnetTest({ workspaceRoot: folder.uri.fsPath, projectFile, testName });
      } else {
        result = await runFocusedVitest({ workspaceRoot: folder.uri.fsPath, testFile: relativeFile, testName });
      }
      const channel = vscode.window.createOutputChannel(options.productLabel);
      channel.appendLine(result.stdout || result.stderr || `Vitest exited ${result.exitCode}`);
      channel.show(true);
      await vscode.window.showInformationMessage(result.exitCode === 0 ? "Focused test passed." : `Focused test failed. See ${options.productLabel} output.`);
    }),
    vscode.commands.registerCommand(`${options.commandPrefix}.verifyFourTier`, async () => {
      const folder = vscode.workspace.workspaceFolders?.[0];
      if (!folder) return;
      const drifts = verifyFourTier(folder.uri.fsPath);
      const channel = vscode.window.createOutputChannel(`${options.productLabel} Drift`);
      channel.clear();
      channel.appendLine(JSON.stringify(drifts, null, 2));
      channel.show(true);
      await vscode.window.showInformationMessage(`${options.productLabel} found ${drifts.length} cross-layer drift${drifts.length === 1 ? "" : "s"}.`);
    }),
    vscode.commands.registerCommand(`${options.commandPrefix}.showPruningReason`, async (finding) => { if (finding) await vscode.window.showInformationMessage(`${finding.kind}: ${finding.reason}`); }),
  );
}

export function activate(context: vscode.ExtensionContext) {
  activateBoundaryGuard(context);
}

export function deactivate() {}
