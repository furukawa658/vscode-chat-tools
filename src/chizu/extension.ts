import * as vscode from "vscode";
import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { MultiLanguageAst } from "./ast";
import { AstCache } from "./cache";
import { ChizuBridge } from "./host";

interface McpProviderApi {
  registerMcpServerDefinitionProvider(id: string, provider: object): vscode.Disposable;
}

export async function activate(context: vscode.ExtensionContext): Promise<void> {
  const workspaceRoots = vscode.workspace.workspaceFolders?.map((folder) => folder.uri.fsPath) ?? [];
  if (workspaceRoots.length === 0) {
    void vscode.window.showWarningMessage("Chizu MCP is active but no workspace folder is open.");
    return;
  }

  const serverPath = join(context.extensionUri.fsPath, "dist", "mcp-server.js");
  if (!existsSync(serverPath)) {
    void vscode.window.showErrorMessage("Chizu MCP could not start because its packaged server is missing. Reinstall the extension.");
    return;
  }

  const ast = new MultiLanguageAst(join(context.extensionUri.fsPath, "dist", "wasm"));
  await ast.init();
  const astCache = new AstCache(ast);
  const token = randomBytes(24).toString("hex");
  const bridge = new ChizuBridge(token, workspaceRoots, astCache, (filePath) => ast.isSupported(filePath));
  const port = await bridge.start();
  const watcher = vscode.workspace.createFileSystemWatcher("**/*");
  const invalidate = (uri: vscode.Uri) => astCache.invalidate(uri.fsPath);
  context.subscriptions.push(
    bridge,
    watcher,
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
      return workspaceRoots.map((workspaceRoot) => new Definition(
        `Chizu MCP - ${workspaceRoot.split(/[\\/]/).filter(Boolean).at(-1) ?? workspaceRoot}`,
        process.execPath,
        [serverPath, "--workspace", workspaceRoot],
        {
          ELECTRON_RUN_AS_NODE: "1",
          CHIZU_BRIDGE_HOST: "127.0.0.1",
          CHIZU_BRIDGE_PORT: String(port),
          CHIZU_BRIDGE_TOKEN: token,
        },
        "0.1.10",
      ));
    },
  };

  const lm = vscode.lm as unknown as McpProviderApi;
  context.subscriptions.push(lm.registerMcpServerDefinitionProvider("shunsukef.chizu-mcp", provider));
  context.subscriptions.push(vscode.commands.registerCommand("chizu.showStatus", async () => {
    await vscode.window.showInformationMessage(
      `Chizu MCP is serving ${workspaceRoots.length} workspace${workspaceRoots.length === 1 ? "" : "s"} on loopback port ${port}.`,
    );
  }));
}

export function deactivate(): void {}
