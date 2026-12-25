import * as vscode from "vscode";
import { existsSync } from "node:fs";
import { extname, join } from "node:path";
import { activateAgentGuard, deactivateAgentGuard } from "./agent-guard";
import { activateGuardianStatus, setGuardianState } from "./guardian-status";
import { registerCopilotHookCommands } from "./hook-installation";
import { binaryPath, runVerdict, type RustVerdict } from "./runtime";

interface McpProviderApi {
  registerMcpServerDefinitionProvider(id: string, provider: object): vscode.Disposable;
}

interface LastResult {
  verdict: RustVerdict;
  documentVersion: number;
  explanation?: string;
}

const diagnosticCode = "agent-guardians-code-outlier";
const sourceName = "Agent Guardians - Code Guard";

function configuration(uri?: vscode.Uri): vscode.WorkspaceConfiguration {
  return vscode.workspace.getConfiguration("agentGuardians.code", uri);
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
  activateGuardianStatus(context);
  activateAgentGuard(context);
  registerCopilotHookCommands(context);

  const extensionRoot = context.extensionUri.fsPath;
  const executable = binaryPath(extensionRoot);
  const diagnostics = vscode.languages.createDiagnosticCollection("agent-guardians-code");
  const results = new Map<string, LastResult>();
  const generations = new Map<string, number>();
  let detected = context.globalState.get<number>("agentGuardians.code.detected", 0);
  let corrected = context.globalState.get<number>("agentGuardians.code.corrected", 0);

  if (!existsSync(executable)) {
    setGuardianState("code", "error", "Native analyzer is missing");
    void vscode.window.showErrorMessage("Agent Guardians Code Guard binary is missing. Reinstall the extension.");
    return;
  }

  const updateStatus = (text: string, tooltip: string, level: "ready" | "warning" | "error" | "disabled" = "ready"): void => {
    setGuardianState("code", level, `${text}\n${tooltip}\nDetected: ${detected}  Corrected: ${corrected}`);
  };

  const registerMcp = (): void => {
    const Definition = (vscode as unknown as {
      McpStdioServerDefinition: new (label: string, command: string, args?: string[], env?: Record<string, string | number | null>, version?: string) => unknown;
    }).McpStdioServerDefinition;
    const provider = {
      provideMcpServerDefinitions() {
        return [new Definition("Code Guard", executable, ["mcp"], undefined, context.extension.packageJSON.version as string)];
      },
    };
    const lm = vscode.lm as unknown as McpProviderApi;
    context.subscriptions.push(lm.registerMcpServerDefinitionProvider("agent-guardians.code", provider));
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
      updateStatus("TYPE ERRORS", "Code Guard skips structural analysis until existing diagnostics are resolved.", "warning");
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
        await context.globalState.update("agentGuardians.code.detected", detected);
        updateStatus(`${verdict.residual.toFixed(2)} OUTLIER`, verdictJson(verdict, explanation), "warning");
      } else if (verdict.verdict === "insufficient-data") {
        updateStatus("NEED PEERS", verdictJson(verdict));
      } else {
        if (previous?.verdict === "outlier") {
          corrected += 1;
          await context.globalState.update("agentGuardians.code.corrected", corrected);
          void vscode.window.showInformationMessage(`Code Guard: structural mismatch corrected. Residual ${previous.residual.toFixed(3)} -> ${verdict.residual.toFixed(3)}.`);
        }
        updateStatus(`${verdict.residual.toFixed(2)} OK`, verdictJson(verdict));
      }
      return verdict;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      updateStatus("ERROR", message, "error");
      void vscode.window.showErrorMessage(`Code Guard could not scan ${document.fileName}: ${message}`);
      return undefined;
    }
  };

  const scanFolder = async (): Promise<void> => {
    const folder = vscode.workspace.workspaceFolders?.[0];
    if (!folder) {
      void vscode.window.showInformationMessage("Open a workspace folder before scanning with Code Guard.");
      return;
    }
    const maxFiles = Math.max(1, configuration(folder.uri).get<number>("maxFolderScanFiles", 200));
    const pattern = new vscode.RelativePattern(folder, `**/*.{${[...targetExtensions(folder.uri)].join(",")}}`);
    const uris = await vscode.workspace.findFiles(pattern, "**/{node_modules,dist,build,out,.git,target}/**", maxFiles + 1);
    if (uris.length > maxFiles) void vscode.window.showWarningMessage(`Code Guard stopped after the configured limit of ${maxFiles} files.`);
    let outliers = 0;
    let abstentions = 0;
    await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: "Code Guard: Scanning workspace", cancellable: true }, async (progress, token) => {
      for (const [index, uri] of uris.slice(0, maxFiles).entries()) {
        if (token.isCancellationRequested) break;
        progress.report({ increment: 100 / Math.min(uris.length, maxFiles), message: `${index + 1}/${Math.min(uris.length, maxFiles)}` });
        const verdict = await analyze(await vscode.workspace.openTextDocument(uri), token);
        if (verdict?.verdict === "outlier") outliers += 1;
        if (verdict?.verdict === "insufficient-data") abstentions += 1;
      }
    });
    void vscode.window.showInformationMessage(`Code Guard scan complete: ${outliers} outlier${outliers === 1 ? "" : "s"}, ${abstentions} insufficient-data file${abstentions === 1 ? "" : "s"}.`);
  };

  context.subscriptions.push(
    diagnostics,
    vscode.workspace.onDidSaveTextDocument((document) => { void analyze(document); }),
    vscode.workspace.onDidCloseTextDocument((document) => {
      diagnostics.delete(document.uri);
      results.delete(document.uri.toString());
      generations.delete(document.uri.toString());
    }),
    vscode.workspace.onDidChangeConfiguration((event) => {
      if (!event.affectsConfiguration("agentGuardians.code")) return;
      const enabled = configuration().get<boolean>("enabled", true);
      updateStatus(enabled ? "ON" : "OFF", enabled ? "Scan saved files for structural outliers." : "Structural scanning is disabled.", enabled ? "ready" : "disabled");
      if (enabled) for (const document of vscode.workspace.textDocuments) void analyze(document);
    }),
    vscode.commands.registerCommand("agentGuardians.code.scanDocument", async () => {
      const document = vscode.window.activeTextEditor?.document;
      if (!document || !isTargetDocument(document)) {
        void vscode.window.showInformationMessage("Open a configured source file before scanning with Code Guard.");
        return;
      }
      const verdict = await analyze(document);
      if (verdict) void vscode.window.showInformationMessage(`Code Guard: ${verdict.verdict}.`);
    }),
    vscode.commands.registerCommand("agentGuardians.code.scanFolder", scanFolder),
    vscode.commands.registerCommand("agentGuardians.code.copyLastResult", async () => {
      const document = vscode.window.activeTextEditor?.document;
      const result = document ? results.get(document.uri.toString()) : undefined;
      if (!result) {
        void vscode.window.showInformationMessage("Code Guard has no result for the active document.");
        return;
      }
      await vscode.env.clipboard.writeText(verdictJson(result.verdict, result.explanation));
      void vscode.window.showInformationMessage("Code Guard copied the latest verdict JSON.");
    }),
    vscode.commands.registerCommand("agentGuardians.code.toggleEnabled", async () => {
      const current = configuration().get<boolean>("enabled", true);
      await configuration().update("enabled", !current, vscode.ConfigurationTarget.Workspace);
    }),
  );

  registerMcp();
  updateStatus("ON", "Code Guard structural analysis is ready.");
}

export function deactivate(): void {
  deactivateAgentGuard();
}
