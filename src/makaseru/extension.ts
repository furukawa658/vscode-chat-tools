import * as vscode from "vscode";
import { existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { MAKASERU_INSTRUCTIONS, ORCHESTRATOR_AGENT_TEMPLATE, WORKER_AGENT_TEMPLATE, upsertMakaseruInstructions } from "./agent-rules";
import { refreshTaskGateDiagnostics } from "./diagnostics";
import { readWorkspaceStatus, statusText, workspaceDatabasePath, workspaceHash, workspaceLabel } from "./status";
import { TaskGateBoardProvider } from "./webview-board";

interface McpProviderApi {
  registerMcpServerDefinitionProvider(id: string, provider: object): vscode.Disposable;
}

export function activate(ctx: vscode.ExtensionContext) {
  const lm = vscode.lm as unknown as McpProviderApi;
  const serverPath = join(ctx.extensionUri.fsPath, "dist", "mcp-server.js");
  const wasmPath = join(ctx.extensionUri.fsPath, "dist", "sql-wasm.wasm");
  if (!existsSync(serverPath) || !existsSync(wasmPath)) {
    void vscode.window.showErrorMessage("TaskGate could not start because its packaged server files are missing. Reinstall the extension.");
    return;
  }
  const storagePath = ctx.globalStorageUri.fsPath;
  mkdirSync(storagePath, { recursive: true });
  const workspaceRoots = vscode.workspace.workspaceFolders?.map((folder) => folder.uri.fsPath) ?? [storagePath];
  const databases = workspaceRoots.map((workspaceRoot) => ({
    workspaceRoot,
    databasePath: workspaceDatabasePath(storagePath, workspaceRoot),
  }));
  const allowedCommands = vscode.workspace.getConfiguration("makaseru").get<string>("allowedCommands", "cargo,npm,bun,pnpm,yarn,dotnet,pytest,python,go,git");
  const maxAutoRetries = vscode.workspace.getConfiguration("taskgate").get<number>("maxAutoRetries", 2);
  const diagnosticsEnabled = vscode.workspace.getConfiguration("taskgate").get<boolean>("diagnosticsEnabled", true);

  const provider = {
    provideMcpServerDefinitions() {
      const Definition = (vscode as unknown as { McpStdioServerDefinition: new (label: string, command: string, args?: string[], env?: Record<string, string | number | null>, version?: string) => unknown }).McpStdioServerDefinition;
      return [new Definition(
        `TaskGate - ${workspaceRoots.length} workspace${workspaceRoots.length === 1 ? "" : "s"}`,
        process.execPath,
        [serverPath, "--storage", storagePath, ...workspaceRoots.flatMap((workspaceRoot) => ["--workspace", workspaceRoot])],
        { ELECTRON_RUN_AS_NODE: "1", MAKASERU_ALLOWED_CMDS: allowedCommands, MAKASERU_SQL_WASM_PATH: wasmPath, TASKGATE_MAX_AUTO_RETRIES: String(maxAutoRetries), TASKGATE_DIAGNOSTICS_ENABLED: String(diagnosticsEnabled) },
        "0.4.1",
      )];
    },
  };

  ctx.subscriptions.push(lm.registerMcpServerDefinitionProvider("shunsukef.makaseru-mcp", provider));
  const bar = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 99);
  const diagnosticCollection = vscode.languages.createDiagnosticCollection("taskgate");
  const boardProvider = new TaskGateBoardProvider(databases);
  const refreshStatus = () => {
    const statuses = databases.map(({ workspaceRoot, databasePath }) => readWorkspaceStatus(databasePath, workspaceRoot));
    bar.text = statusText(statuses);
    refreshTaskGateDiagnostics(
      diagnosticCollection,
      databases,
      vscode.workspace.getConfiguration("taskgate").get<boolean>("diagnosticsEnabled", true),
    );
    bar.tooltip = statuses.map((status) => {
      const attention = `P:${status.waitingPlanApproval} Q:${status.waitingParent} R:${status.needsParentReview} E:${status.escalated}`;
      return `${workspaceLabel(status.workspaceRoot)} (${status.workspaceHash.slice(0, 6)}): ${attention}`;
    }).join("\n");
  };
  refreshStatus();
  const timer = setInterval(refreshStatus, 2_000);
  bar.tooltip = bar.tooltip || "TaskGate has no pending tasks.";
  bar.command = "makaseru.showStatus";
  bar.show();
  ctx.subscriptions.push(
    bar,
    diagnosticCollection,
    boardProvider,
    { dispose: () => clearInterval(timer) },
    vscode.workspace.onDidChangeConfiguration((event) => {
      if (event.affectsConfiguration("taskgate") || event.affectsConfiguration("makaseru")) refreshStatus();
    }),
    vscode.commands.registerCommand("makaseru.showBoard", () => boardProvider.reveal()),
    vscode.commands.registerCommand("makaseru.showStatus", async () => {
      const statuses = databases.map(({ workspaceRoot, databasePath }) => readWorkspaceStatus(databasePath, workspaceRoot));
      await vscode.window.showInformationMessage(statuses.map((status) =>
        `${workspaceLabel(status.workspaceRoot)}: plans ${status.waitingPlanApproval}, questions ${status.waitingParent}, reviews ${status.needsParentReview}, escalated ${status.escalated}`,
      ).join("\n"));
    }),
    vscode.commands.registerCommand("makaseru.initAgentRules", initializeAgentRules),
  );
}

async function initializeAgentRules(): Promise<void> {
  const folders = vscode.workspace.workspaceFolders;
  if (!folders?.length) {
    void vscode.window.showErrorMessage("TaskGate: Open a workspace folder before initializing agent rules.");
    return;
  }
  const folder = folders.length === 1
    ? folders[0]
    : await selectWorkspaceFolder(folders);
  if (!folder) return;

  const githubUri = vscode.Uri.joinPath(folder.uri, ".github");
  const agentsUri = vscode.Uri.joinPath(githubUri, "agents");
  const instructionsUri = vscode.Uri.joinPath(githubUri, "copilot-instructions.md");
  await vscode.workspace.fs.createDirectory(agentsUri);
  await upsertInstructions(instructionsUri);
  const created = await Promise.all([
    writeAgentTemplate(vscode.Uri.joinPath(agentsUri, "makaseru-orchestrator.agent.md"), ORCHESTRATOR_AGENT_TEMPLATE),
    writeAgentTemplate(vscode.Uri.joinPath(agentsUri, "makaseru-worker.agent.md"), WORKER_AGENT_TEMPLATE),
  ]);
  const detail = created.some(Boolean)
    ? "Updated instructions and created the missing TaskGate agent definitions."
    : "Updated instructions. Existing TaskGate agent definitions were preserved.";
  void vscode.window.showInformationMessage(`TaskGate rules initialized for ${folder.name}. ${detail}`);
}

async function selectWorkspaceFolder(folders: readonly vscode.WorkspaceFolder[]): Promise<vscode.WorkspaceFolder | undefined> {
  const selected = await vscode.window.showQuickPick(folders.map((folder) => ({ label: folder.name, folder })), {
    placeHolder: "Choose the workspace that should use TaskGate agent rules",
  });
  return selected?.folder;
}

async function upsertInstructions(uri: vscode.Uri): Promise<void> {
  let existing = "";
  try {
    existing = new TextDecoder("utf-8").decode(await vscode.workspace.fs.readFile(uri));
  } catch {}
  const updated = upsertMakaseruInstructions(existing, MAKASERU_INSTRUCTIONS);
  await vscode.workspace.fs.writeFile(uri, new TextEncoder().encode(updated));
}

async function writeAgentTemplate(uri: vscode.Uri, content: string): Promise<boolean> {
  try {
    await vscode.workspace.fs.stat(uri);
    const fileName = uri.path.split("/").pop() ?? "agent file";
    const choice = await vscode.window.showWarningMessage(
      `${fileName} already exists. Overwrite it with the TaskGate template?`,
      "Overwrite",
      "Keep existing",
    );
    if (choice !== "Overwrite") return false;
  } catch {}
  await vscode.workspace.fs.writeFile(uri, new TextEncoder().encode(content));
  return true;
}

export function deactivate() {}
