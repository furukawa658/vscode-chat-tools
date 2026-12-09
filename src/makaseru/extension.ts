import * as vscode from "vscode";
import { existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { MAKASERU_INSTRUCTIONS, ORCHESTRATOR_AGENT_TEMPLATE, WORKER_AGENT_TEMPLATE, upsertMakaseruInstructions } from "./agent-rules";
import { readWorkspaceStatus, statusText, workspaceDatabasePath, workspaceHash, workspaceLabel } from "./status";

interface McpProviderApi {
  registerMcpServerDefinitionProvider(id: string, provider: object): vscode.Disposable;
}

export function activate(ctx: vscode.ExtensionContext) {
  const lm = vscode.lm as unknown as McpProviderApi;
  const serverPath = join(ctx.extensionUri.fsPath, "dist", "mcp-server.js");
  const wasmPath = join(ctx.extensionUri.fsPath, "dist", "sql-wasm.wasm");
  if (!existsSync(serverPath) || !existsSync(wasmPath)) {
    void vscode.window.showErrorMessage("Makaseru MCP could not start because its packaged server files are missing. Reinstall the extension.");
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

  const provider = {
    provideMcpServerDefinitions() {
      const Definition = (vscode as unknown as { McpStdioServerDefinition: new (label: string, command: string, args?: string[], env?: Record<string, string | number | null>, version?: string) => unknown }).McpStdioServerDefinition;
      return databases.map(({ workspaceRoot, databasePath }) => new Definition(
        `Makaseru MCP - ${workspaceLabel(workspaceRoot)} (${workspaceHash(workspaceRoot).slice(0, 6)})`,
        process.execPath,
        [serverPath, "--workspace", workspaceRoot, "--db", databasePath],
        { ELECTRON_RUN_AS_NODE: "1", MAKASERU_ALLOWED_CMDS: allowedCommands, MAKASERU_SQL_WASM_PATH: wasmPath },
        "0.3.5",
      ));
    },
  };

  ctx.subscriptions.push(lm.registerMcpServerDefinitionProvider("shunsukef.makaseru-mcp", provider));
  const bar = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 99);
  const refreshStatus = () => {
    const statuses = databases.map(({ workspaceRoot, databasePath }) => readWorkspaceStatus(databasePath, workspaceRoot));
    bar.text = statusText(statuses);
    bar.tooltip = statuses.map((status) => {
      const attention = `P:${status.waitingPlanApproval} Q:${status.waitingParent} R:${status.needsParentReview} E:${status.escalated}`;
      return `${workspaceLabel(status.workspaceRoot)} (${status.workspaceHash.slice(0, 6)}): ${attention}`;
    }).join("\n");
  };
  refreshStatus();
  const timer = setInterval(refreshStatus, 2_000);
  bar.tooltip = bar.tooltip || "Makaseru MCP has no pending tasks.";
  bar.command = "makaseru.showStatus";
  bar.show();
  ctx.subscriptions.push(
    bar,
    { dispose: () => clearInterval(timer) },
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
    void vscode.window.showErrorMessage("Makaseru: Open a workspace folder before initializing agent rules.");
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
    ? "Updated instructions and created the missing Makaseru agent definitions."
    : "Updated instructions. Existing Makaseru agent definitions were preserved.";
  void vscode.window.showInformationMessage(`Makaseru rules initialized for ${folder.name}. ${detail}`);
}

async function selectWorkspaceFolder(folders: readonly vscode.WorkspaceFolder[]): Promise<vscode.WorkspaceFolder | undefined> {
  const selected = await vscode.window.showQuickPick(folders.map((folder) => ({ label: folder.name, folder })), {
    placeHolder: "Choose the workspace that should use Makaseru agent rules",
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
      `${fileName} already exists. Overwrite it with the Makaseru template?`,
      "Overwrite",
      "Keep existing",
    );
    if (choice !== "Overwrite") return false;
  } catch {}
  await vscode.workspace.fs.writeFile(uri, new TextEncoder().encode(content));
  return true;
}

export function deactivate() {}
