import * as vscode from "vscode";
import { existsSync } from "node:fs";
import { join } from "node:path";

interface McpProviderApi {
  registerMcpServerDefinitionProvider(id: string, provider: object): vscode.Disposable;
}

export function activate(context: vscode.ExtensionContext): void {
  const serverPath = join(context.extensionUri.fsPath, "dist", "mcp-server.js");
  if (!existsSync(serverPath)) return;
  const lm = vscode.lm as unknown as McpProviderApi;
  const Definition = (vscode as unknown as { McpStdioServerDefinition: new (label: string, command: string, args?: string[], env?: Record<string, string | number | null>, version?: string) => unknown }).McpStdioServerDefinition;
  context.subscriptions.push(lm.registerMcpServerDefinitionProvider("shunsukef.teraterm-mcp", {
    provideMcpServerDefinitions: () => {
      const ttpmacro = vscode.workspace.getConfiguration("teraterm-mcp").get<string>("ttpmacroPath", "");
      const env: Record<string, string | number | null> = { ELECTRON_RUN_AS_NODE: "1" };
      if (ttpmacro) env.TERATERM_MCP_TTPMACRO = ttpmacro;
      return [new Definition("TERATERM-X-RAY", process.execPath, [serverPath], env, "0.2.0")];
    },
  }));
  context.subscriptions.push(vscode.commands.registerCommand("teraterm-mcp.showSetup", async () => {
    await vscode.window.showInformationMessage("Register SSH credentials with: cmdkey /generic:TeraTermMCP:<name> /user:<user> /pass:<password>");
  }));
}

export function deactivate(): void {}
