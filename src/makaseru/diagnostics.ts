import { isAbsolute, relative, resolve, sep } from "node:path";
import * as vscode from "vscode";
import { readWorkspaceStatus } from "./status";

export interface DiagnosticDatabase {
  workspaceRoot: string;
  databasePath: string;
}

export function refreshTaskGateDiagnostics(collection: vscode.DiagnosticCollection, databases: DiagnosticDatabase[], enabled: boolean): void {
  collection.clear();
  if (!enabled) return;
  const byUri = new Map<string, { uri: vscode.Uri; diagnostics: vscode.Diagnostic[] }>();
  for (const { workspaceRoot, databasePath } of databases) {
    const status = readWorkspaceStatus(databasePath, workspaceRoot);
    for (const item of status.diagnostics ?? []) {
      const fullPath = resolve(workspaceRoot, item.path);
      const rel = relative(workspaceRoot, fullPath);
      if (rel === ".." || rel.startsWith(`..${sep}`) || isAbsolute(rel)) continue;
      const uri = vscode.Uri.file(fullPath);
      const line = Math.max(0, item.line - 1);
      const diagnostic = new vscode.Diagnostic(
        new vscode.Range(line, 0, line, Number.MAX_SAFE_INTEGER),
        `${item.code}: ${item.message}`,
        vscode.DiagnosticSeverity.Error,
      );
      diagnostic.source = "TaskGate";
      diagnostic.code = item.code;
      const entry = byUri.get(uri.toString()) ?? { uri, diagnostics: [] };
      entry.diagnostics.push(diagnostic);
      byUri.set(uri.toString(), entry);
    }
  }
  for (const entry of byUri.values()) collection.set(entry.uri, entry.diagnostics);
}
