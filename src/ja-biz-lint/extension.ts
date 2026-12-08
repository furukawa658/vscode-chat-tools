import * as vscode from "vscode";
import { join } from "node:path";
import { binaryFileName } from "./runtime";

interface McpProviderApi {
  registerMcpServerDefinitionProvider(id: string, provider: object): vscode.Disposable;
}

export function activate(context: vscode.ExtensionContext): void {
  const Definition = (vscode as unknown as {
    McpStdioServerDefinition: new (label: string, command: string, args?: string[], env?: Record<string, string | number | null>, cwd?: string, version?: string) => unknown;
  }).McpStdioServerDefinition;
  const executable = join(context.extensionUri.fsPath, "bin", binaryFileName());
  const provider = vscode.lm as unknown as McpProviderApi;
  const emitter = new vscode.EventEmitter<void>();
  const folders = () => vscode.workspace.workspaceFolders ?? [];
  const roots = () => folders().map((folder) => folder.uri.fsPath).join(require("node:path").delimiter);
  const providerDisposable = provider.registerMcpServerDefinitionProvider("shunsukef.ja-biz-lint", {
    onDidChangeMcpServerDefinitions: emitter.event,
    provideMcpServerDefinitions: () => {
      const workspaceFolders = folders();
      if (workspaceFolders.length === 0) return [];
      return [new Definition("JA Biz Lint MCP", executable, [], {
        JA_BIZ_LINT_ROOTS: roots(),
      }, workspaceFolders[0].uri.fsPath, context.extension.packageJSON.version as string)];
    },
  });
  context.subscriptions.push(providerDisposable, emitter);
  context.subscriptions.push(vscode.workspace.onDidChangeWorkspaceFolders(() => emitter.fire()));
}

export function deactivate(): void {}
