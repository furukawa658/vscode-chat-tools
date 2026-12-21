import * as vscode from "vscode";
import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { buildExternalMcpConfigJson, upsertMarkedSection } from "./agent-instructions";
import { MultiLanguageAst } from "./ast";
import { AstCache } from "./cache";
import { ChizuBridge } from "./host";
import { TokenSavingsTracker, type TokenSavingsSnapshot } from "./token-savings";

interface McpProviderApi {
  registerMcpServerDefinitionProvider(id: string, provider: object): vscode.Disposable;
}

interface SetupChoice extends vscode.QuickPickItem {
  id: "copilot" | "cursor" | "claude" | "copy-mcp-json";
}

const WELCOME_KEY = "repomap.welcomeShown.v1";

function formatCompactNumber(value: number): string {
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(2)}M`;
  if (value >= 1_000) return `${(value / 1_000).toFixed(1)}k`;
  return String(value);
}

function updateTokenStatus(item: vscode.StatusBarItem, snapshot: TokenSavingsSnapshot): void {
  item.text = `$(zap) ${formatCompactNumber(snapshot.todaySavedTokens)} tokens saved`;
  const markdown = new vscode.MarkdownString();
  markdown.appendMarkdown("### RepoMap MCP context savings\n\n");
  markdown.appendMarkdown(`- Today: \`${snapshot.todaySavedTokens.toLocaleString()}\` tokens (${snapshot.todayCalls} calls)\n`);
  markdown.appendMarkdown(`- All-time: \`${snapshot.totalSavedTokens.toLocaleString()}\` tokens\n\n`);
  const entries = Object.entries(snapshot.byTool).sort((left, right) => right[1].savedTokens - left[1].savedTokens);
  if (entries.length > 0) {
    markdown.appendMarkdown("**All-time by tool**\n\n");
    markdown.appendMarkdown("| Tool | Calls | Saved | Reduction |\n| :--- | ---: | ---: | ---: |\n");
    for (const [tool, record] of entries) {
      const reduction = record.baselineTokens > 0
        ? `${Math.round(record.savedTokens / record.baselineTokens * 100)}%`
        : "0%";
      markdown.appendMarkdown(`| \`${tool}\` | ${record.calls} | ${formatCompactNumber(record.savedTokens)} | ${reduction} |\n`);
    }
    markdown.appendMarkdown("\n");
  }
  markdown.appendMarkdown("_Estimates use file-size metadata and bounded response length._\n\n");
  markdown.appendMarkdown("Click to copy the summary or reset counters.");
  item.tooltip = markdown;
}

async function pickWorkspaceRoot(workspaceRoots: readonly string[]): Promise<string | undefined> {
  if (workspaceRoots.length === 1) return workspaceRoots[0];
  return (await vscode.window.showWorkspaceFolderPick({
    placeHolder: "Choose the workspace to initialize for RepoMap MCP",
  }))?.uri.fsPath;
}

export async function activate(context: vscode.ExtensionContext): Promise<void> {
  const workspaceRoots = vscode.workspace.workspaceFolders?.map((folder) => folder.uri.fsPath) ?? [];
  if (workspaceRoots.length === 0) {
    void vscode.window.showWarningMessage("RepoMap MCP is active but no workspace folder is open.");
    return;
  }

  const serverPath = join(context.extensionUri.fsPath, "dist", "mcp-server.js");
  if (!existsSync(serverPath)) {
    void vscode.window.showErrorMessage("RepoMap MCP could not start because its packaged server is missing. Reinstall the extension.");
    return;
  }

  const tracker = new TokenSavingsTracker(context.globalState);
  const ast = new MultiLanguageAst(join(context.extensionUri.fsPath, "dist", "wasm"));
  await ast.init();
  const astCache = new AstCache(ast);
  const workspaceTokens = new Map(workspaceRoots.map((workspaceRoot) => [workspaceRoot, randomBytes(24).toString("hex")]));
  let savingsPersistenceWarned = false;
  const bridge = new ChizuBridge(
    workspaceTokens,
    workspaceRoots,
    astCache,
    (filePath) => ast.isSupported(filePath),
    tracker,
    () => {
      if (savingsPersistenceWarned) return;
      savingsPersistenceWarned = true;
      void vscode.window.showWarningMessage("RepoMap MCP token-saving estimates could not be persisted. Current values remain available until VS Code restarts.");
    },
  );
  const port = await bridge.start();
  const watcher = vscode.workspace.createFileSystemWatcher("**/*");
  const invalidate = (uri: vscode.Uri) => astCache.invalidate(uri.fsPath);
  const statusBarItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 100);
  statusBarItem.command = "chizu.showTokenSavingsMenu";
  updateTokenStatus(statusBarItem, tracker.getSnapshot());
  statusBarItem.show();
  const statusListener = tracker.onDidChange((snapshot) => updateTokenStatus(statusBarItem, snapshot));
  const rolloverTimer = setInterval(() => updateTokenStatus(statusBarItem, tracker.getSnapshot()), 60_000);
  context.subscriptions.push(
    tracker,
    bridge,
    watcher,
    statusBarItem,
    statusListener,
    { dispose: () => clearInterval(rolloverTimer) },
    watcher.onDidCreate(invalidate),
    watcher.onDidChange(invalidate),
    watcher.onDidDelete(invalidate),
    vscode.workspace.onDidChangeTextDocument((event) => astCache.invalidate(event.document.uri.fsPath)),
    vscode.workspace.onDidSaveTextDocument((document) => astCache.invalidate(document.uri.fsPath)),
    { dispose: () => ast.dispose() },
  );

  const Definition = (vscode as unknown as {
    McpStdioServerDefinition: new (
      label: string,
      command: string,
      args?: string[],
      env?: Record<string, string | number | null>,
      version?: string,
    ) => unknown;
  }).McpStdioServerDefinition;
  const provider = {
    provideMcpServerDefinitions() {
      return workspaceRoots.map((workspaceRoot) => {
        const sessionToken = workspaceTokens.get(workspaceRoot);
        if (!sessionToken) throw new Error(`RepoMap MCP has no session token for ${workspaceRoot}`);
        return new Definition(
          `RepoMap MCP - ${workspaceRoot.split(/[\\/]/).filter(Boolean).at(-1) ?? workspaceRoot}`,
          process.execPath,
          [serverPath, "--workspace", workspaceRoot],
          {
            ELECTRON_RUN_AS_NODE: "1",
            CHIZU_BRIDGE_HOST: "127.0.0.1",
            CHIZU_BRIDGE_PORT: String(port),
            CHIZU_BRIDGE_TOKEN: sessionToken,
          },
          context.extension.packageJSON.version,
        );
      });
    },
  };

  const lm = vscode.lm as unknown as McpProviderApi;
  context.subscriptions.push(lm.registerMcpServerDefinitionProvider("shunsukef.chizu-mcp", provider));
  context.subscriptions.push(vscode.commands.registerCommand("chizu.showStatus", async () => {
    const snapshot = tracker.getSnapshot();
    await vscode.window.showInformationMessage(
      `RepoMap MCP is serving ${workspaceRoots.length} workspace${workspaceRoots.length === 1 ? "" : "s"} on loopback port ${port}. ${snapshot.todaySavedTokens.toLocaleString()} tokens saved today.`,
    );
  }));
  context.subscriptions.push(vscode.commands.registerCommand("chizu.showTokenSavingsMenu", async () => {
    const snapshot = tracker.getSnapshot();
    const action = await vscode.window.showQuickPick([
      { id: "copy", label: "$(copy) Copy savings summary", description: `${snapshot.todaySavedTokens.toLocaleString()} tokens saved today` },
      { id: "reset", label: "$(refresh) Reset token savings", description: "Clear today and all-time estimates" },
    ], { placeHolder: "RepoMap MCP context savings" });
    if (!action) return;
    if (action.id === "copy") {
      await vscode.env.clipboard.writeText(
        `Saved approximately ${snapshot.todaySavedTokens.toLocaleString()} tokens today (${snapshot.totalSavedTokens.toLocaleString()} all-time) with RepoMap MCP.`,
      );
      void vscode.window.showInformationMessage("RepoMap MCP savings summary copied.");
      return;
    }
    const confirmation = await vscode.window.showWarningMessage(
      "Reset all RepoMap MCP token-saving estimates?",
      { modal: true },
      "Reset",
    );
    if (confirmation === "Reset") {
      await tracker.reset();
      void vscode.window.showInformationMessage("RepoMap MCP token savings were reset.");
    }
  }));
  context.subscriptions.push(vscode.commands.registerCommand("chizu.initializeAgentInstructions", async () => {
    const workspaceRoot = await pickWorkspaceRoot(workspaceRoots);
    if (!workspaceRoot) return;
    const choice = await vscode.window.showQuickPick<SetupChoice>([
      { id: "copilot", label: "GitHub Copilot", description: ".github/copilot-instructions.md" },
      { id: "cursor", label: "Cursor", description: ".cursorrules" },
      { id: "claude", label: "Claude Code", description: "CLAUDE.md" },
      { id: "copy-mcp-json", label: "Copy MCP configuration", description: "mcp.json-compatible local stdio server entry" },
    ], { placeHolder: "Initialize RepoMap MCP for an AI coding client" });
    if (!choice) return;
    if (choice.id === "copy-mcp-json") {
      const sessionToken = workspaceTokens.get(workspaceRoot);
      if (!sessionToken) {
        void vscode.window.showErrorMessage("RepoMap MCP could not resolve a session token for the selected workspace.");
        return;
      }
      await vscode.env.clipboard.writeText(buildExternalMcpConfigJson({
        command: process.execPath,
        serverPath,
        workspaceRoot,
        port,
        token: sessionToken,
      }));
      void vscode.window.showInformationMessage("RepoMap MCP configuration copied. Keep the session token private.");
      return;
    }
    const targetPath = choice.id === "copilot"
      ? join(workspaceRoot, ".github", "copilot-instructions.md")
      : join(workspaceRoot, choice.id === "cursor" ? ".cursorrules" : "CLAUDE.md");
    try {
      const action = await upsertMarkedSection(targetPath);
      const document = await vscode.workspace.openTextDocument(vscode.Uri.file(targetPath));
      await vscode.window.showTextDocument(document);
      void vscode.window.showInformationMessage(`RepoMap MCP instructions ${action} in ${targetPath}.`);
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      void vscode.window.showErrorMessage(`RepoMap MCP could not initialize ${targetPath}: ${message}`);
    }
  }));

  if (!context.globalState.get<boolean>(WELCOME_KEY, false)) {
    await context.globalState.update(WELCOME_KEY, true);
    void vscode.window.showInformationMessage(
      "RepoMap MCP is ready. Initialize agent instructions to use its bounded tools first.",
      "Initialize",
    ).then((choice) => {
      if (choice === "Initialize") void vscode.commands.executeCommand("chizu.initializeAgentInstructions");
    });
  }
}

export function deactivate(): void {}
