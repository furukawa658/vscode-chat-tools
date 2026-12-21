import * as vscode from "vscode";
import { existsSync } from "node:fs";
import { extname, join } from "node:path";
import { activateAgentGuard, deactivateAgentGuard } from "./agent-guard";
import { binaryPath, runVerdict, type RustVerdict } from "./runtime";

interface McpProviderApi {
  registerMcpServerDefinitionProvider(id: string, provider: object): vscode.Disposable;
}

interface LastResult {
  verdict: RustVerdict;
  documentVersion: number;
  explanation?: string;
}

const diagnosticCode = "shintoghi-structural-outlier";
const sourceName = "Shintoghi";

function configuration(uri?: vscode.Uri): vscode.WorkspaceConfiguration {
  return vscode.workspace.getConfiguration("shintoghi", uri);
}

function targetExtensions(uri?: vscode.Uri): Set<string> {
  const values = configuration(uri).get<string[]>("targetExtensions", ["ts", "tsx", "cs", "rs", "py", "go"]);
  return new Set(values.map((value) => value.replace(/^\./, "").toLowerCase()));
}

function isTargetDocument(document: vscode.TextDocument): boolean {
  return document.uri.scheme === "file"
    && targetExtensions(document.uri).has(extname(document.fileName).slice(1).toLowerCase());
}

function verdictJson(verdict: RustVerdict, explanation?: string): string {
  return JSON.stringify({ ...verdict, explanation: explanation ?? null }, null, 2);
}

function diagnosticFor(document: vscode.TextDocument, verdict: RustVerdict, explanation?: string): vscode.Diagnostic {
  const line = document.lineCount > 0 ? document.lineAt(0) : undefined;
  const range = line ? new vscode.Range(0, 0, 0, Math.min(line.text.length, 80)) : new vscode.Range(0, 0, 0, 0);
  const message = explanation
    ?? `Structural outlier (p=${verdict.p_value.toFixed(3)}, residual ${verdict.residual.toFixed(3)} > ${verdict.threshold.toFixed(3)}). Compare with the closest reference.`;
  const diagnostic = new vscode.Diagnostic(range, message, vscode.DiagnosticSeverity.Warning);
  diagnostic.code = diagnosticCode;
  diagnostic.source = sourceName;
  if (verdict.reference) {
    diagnostic.relatedInformation = [new vscode.DiagnosticRelatedInformation(
      new vscode.Location(vscode.Uri.file(verdict.reference), new vscode.Range(0, 0, 0, 0)),
      "Closest structural reference",
    )];
  }
  return diagnostic;
}

async function explainOutlier(document: vscode.TextDocument, verdict: RustVerdict, token?: vscode.CancellationToken): Promise<string | undefined> {
  if (!configuration(document.uri).get<boolean>("enableSubagentExplanation", false) || !verdict.reference) return undefined;
  const models = await vscode.lm.selectChatModels({ vendor: "copilot" });
  const model = models[0];
  if (!model) return undefined;
  const reference = await vscode.workspace.openTextDocument(vscode.Uri.file(verdict.reference));
  const response = await model.sendRequest([
    vscode.LanguageModelChatMessage.User([
      "対象ファイルと参照ファイルを比較し、構造上の逸脱だけを日本語で1文または2文で説明してください。",
      `対象ファイル: ${document.fileName}`,
      document.getText(),
      `参照ファイル: ${verdict.reference}`,
      reference.getText(),
    ].join("\n\n")),
  ], {}, token);
  let explanation = "";
  for await (const part of response.text) explanation += part;
  return explanation.trim() || undefined;
}

export function activate(context: vscode.ExtensionContext): void {
  activateAgentGuard(context);

  const extensionRoot = context.extensionUri.fsPath;
  const executable = binaryPath(extensionRoot);
  const diagnostics = vscode.languages.createDiagnosticCollection("shintoghi");
  const results = new Map<string, LastResult>();
  const generations = new Map<string, number>();
  const statusBar = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 120);
  statusBar.command = "shintoghi.toggleEnabled";
  let detected = context.globalState.get<number>("shintoghi.detected", 0);
  let corrected = context.globalState.get<number>("shintoghi.corrected", 0);

  if (!existsSync(executable)) {
    void vscode.window.showErrorMessage("Shintoghi native binary is missing. Reinstall the extension.");
    return;
  }

  const updateStatus = (text: string, tooltip: string): void => {
    statusBar.text = `$(shield) ${text}`;
    statusBar.tooltip = `${tooltip}\nDetected: ${detected}  Corrected: ${corrected}`;
    statusBar.show();
  };

  const registerMcp = (): void => {
    const Definition = (vscode as unknown as {
      McpStdioServerDefinition: new (label: string, command: string, args?: string[], env?: Record<string, string | number | null>, version?: string) => unknown;
    }).McpStdioServerDefinition;
    const provider = {
      provideMcpServerDefinitions() {
        return [new Definition("Shintoghi Structural Guard", executable, ["mcp"], undefined, context.extension.packageJSON.version as string)];
      },
    };
    const lm = vscode.lm as unknown as McpProviderApi;
    context.subscriptions.push(lm.registerMcpServerDefinitionProvider("shunsukef.shintoghi", provider));
  };

  const analyze = async (document: vscode.TextDocument, token?: vscode.CancellationToken): Promise<RustVerdict | undefined> => {
    if (!isTargetDocument(document) || !configuration(document.uri).get<boolean>("enabled", true)) {
      if (isTargetDocument(document)) diagnostics.delete(document.uri);
      return undefined;
    }
    const languageErrors = vscode.languages.getDiagnostics(document.uri)
      .filter((diagnostic) => diagnostic.source !== sourceName && diagnostic.severity === vscode.DiagnosticSeverity.Error);
    if (languageErrors.length > 0) {
      diagnostics.delete(document.uri);
      updateStatus("Shintoghi: TYPE ERRORS", "Shintoghi skips structural analysis until existing diagnostics are resolved.");
      return undefined;
    }
    const key = document.uri.toString();
    const generation = (generations.get(key) ?? 0) + 1;
    generations.set(key, generation);
    try {
      const config = configuration(document.uri);
      const verdict = await runVerdict(extensionRoot, {
        file: document.fileName,
        minReferenceFiles: config.get<number>("minReferenceFiles", 3),
        maxReferenceFiles: config.get<number>("maxReferenceFiles", 40),
        maxFileBytes: config.get<number>("maxFileBytes", 200_000),
        alpha: config.get<number>("alpha", 0.05),
        rank: config.get<number>("rankK", 3),
        statePath: join(context.storageUri?.fsPath ?? context.globalStorageUri.fsPath, "loop-state.json"),
      });
      if ((generations.get(key) ?? 0) !== generation) return undefined;
      const previous = results.get(key)?.verdict;
      const explanation = verdict.verdict === "outlier" ? await explainOutlier(document, verdict, token) : undefined;
      diagnostics.set(document.uri, verdict.verdict === "outlier" ? [diagnosticFor(document, verdict, explanation)] : []);
      results.set(key, { verdict, documentVersion: document.version, explanation });
      if (verdict.verdict === "outlier") {
        detected += verdict.loop_guard === "blocked-once" ? 1 : 0;
        await context.globalState.update("shintoghi.detected", detected);
        updateStatus(`Shintoghi: ${verdict.residual.toFixed(2)} OUTLIER`, verdictJson(verdict, explanation));
      } else if (verdict.verdict === "insufficient-data") {
        updateStatus("Shintoghi: NEED PEERS", verdictJson(verdict));
      } else {
        if (previous?.verdict === "outlier") {
          corrected += 1;
          await context.globalState.update("shintoghi.corrected", corrected);
          void vscode.window.showInformationMessage(`Shintoghi: structural mismatch corrected. Residual ${previous.residual.toFixed(3)} -> ${verdict.residual.toFixed(3)}.`);
        }
        updateStatus(`Shintoghi: ${verdict.residual.toFixed(2)} OK`, verdictJson(verdict));
      }
      return verdict;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      updateStatus("Shintoghi: ERROR", message);
      void vscode.window.showErrorMessage(`Shintoghi could not scan ${document.fileName}: ${message}`);
      return undefined;
    }
  };

  const scanFolder = async (): Promise<void> => {
    const folder = vscode.workspace.workspaceFolders?.[0];
    if (!folder) {
      void vscode.window.showInformationMessage("Open a workspace folder before scanning with Shintoghi.");
      return;
    }
    const maxFiles = Math.max(1, configuration(folder.uri).get<number>("maxFolderScanFiles", 200));
    const pattern = new vscode.RelativePattern(folder, `**/*.{${[...targetExtensions(folder.uri)].join(",")}}`);
    const uris = await vscode.workspace.findFiles(pattern, "**/{node_modules,dist,build,out,.git,target}/**", maxFiles + 1);
    if (uris.length > maxFiles) void vscode.window.showWarningMessage(`Shintoghi stopped after the configured limit of ${maxFiles} files.`);
    let outliers = 0;
    let abstentions = 0;
    await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: "Shintoghi: Scanning workspace", cancellable: true }, async (progress, token) => {
      for (const [index, uri] of uris.slice(0, maxFiles).entries()) {
        if (token.isCancellationRequested) break;
        progress.report({ increment: 100 / Math.min(uris.length, maxFiles), message: `${index + 1}/${Math.min(uris.length, maxFiles)}` });
        const verdict = await analyze(await vscode.workspace.openTextDocument(uri), token);
        if (verdict?.verdict === "outlier") outliers += 1;
        if (verdict?.verdict === "insufficient-data") abstentions += 1;
      }
    });
    void vscode.window.showInformationMessage(`Shintoghi scan complete: ${outliers} outlier${outliers === 1 ? "" : "s"}, ${abstentions} insufficient-data file${abstentions === 1 ? "" : "s"}.`);
  };

  context.subscriptions.push(
    diagnostics,
    statusBar,
    vscode.workspace.onDidSaveTextDocument((document) => { void analyze(document); }),
    vscode.workspace.onDidCloseTextDocument((document) => {
      diagnostics.delete(document.uri);
      results.delete(document.uri.toString());
      generations.delete(document.uri.toString());
    }),
    vscode.workspace.onDidChangeConfiguration((event) => {
      if (!event.affectsConfiguration("shintoghi")) return;
      const enabled = configuration().get<boolean>("enabled", true);
      updateStatus(enabled ? "Shintoghi: ON" : "Shintoghi: OFF", enabled ? "Scan saved files for structural outliers." : "Structural scanning is disabled.");
      if (enabled) for (const document of vscode.workspace.textDocuments) void analyze(document);
    }),
    vscode.commands.registerCommand("shintoghi.scanDocument", async () => {
      const document = vscode.window.activeTextEditor?.document;
      if (!document || !isTargetDocument(document)) {
        void vscode.window.showInformationMessage("Open a configured source file before scanning with Shintoghi.");
        return;
      }
      const verdict = await analyze(document);
      if (verdict) void vscode.window.showInformationMessage(`Shintoghi: ${verdict.verdict}.`);
    }),
    vscode.commands.registerCommand("shintoghi.scanFolder", scanFolder),
    vscode.commands.registerCommand("shintoghi.copyLastResult", async () => {
      const document = vscode.window.activeTextEditor?.document;
      const result = document ? results.get(document.uri.toString()) : undefined;
      if (!result) {
        void vscode.window.showInformationMessage("Shintoghi has no result for the active document.");
        return;
      }
      await vscode.env.clipboard.writeText(verdictJson(result.verdict, result.explanation));
      void vscode.window.showInformationMessage("Shintoghi copied the latest verdict JSON.");
    }),
    vscode.commands.registerCommand("shintoghi.toggleEnabled", async () => {
      const current = configuration().get<boolean>("enabled", true);
      await configuration().update("enabled", !current, vscode.ConfigurationTarget.Workspace);
    }),
  );

  registerMcp();
  updateStatus("Shintoghi: ON", "Shintoghi Rust structural guard is ready.");
}

export function deactivate(): void {
  deactivateAgentGuard();
}
