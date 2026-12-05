import * as vscode from "vscode";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { binaryPath, runJaBizLint, scalarColumnToUtf16, type DiagnosticItem, type LintReport } from "./runtime";

interface McpProviderApi {
  registerMcpServerDefinitionProvider(id: string, provider: object): vscode.Disposable;
}

const sourceName = "JA Biz Lint";

function isTarget(document: vscode.TextDocument): boolean {
  return document.uri.scheme === "file" && (document.languageId === "markdown" || document.languageId === "plaintext");
}

function rangeFor(document: vscode.TextDocument, item: DiagnosticItem): vscode.Range {
  const lineIndex = Math.max(0, Math.min(item.line - 1, document.lineCount - 1));
  const line = document.lineAt(lineIndex).text;
  const start = Math.min(line.length, scalarColumnToUtf16(line, item.column));
  const end = Math.min(line.length, scalarColumnToUtf16(line, item.column + item.length));
  return new vscode.Range(lineIndex, start, lineIndex, Math.max(start + 1, end));
}

function toDiagnostic(document: vscode.TextDocument, item: DiagnosticItem): vscode.Diagnostic {
  const severity = item.severity === "warning" ? vscode.DiagnosticSeverity.Warning : vscode.DiagnosticSeverity.Information;
  const diagnostic = new vscode.Diagnostic(rangeFor(document, item), `${item.message}\n改善案: ${item.suggestion}`, severity);
  diagnostic.source = sourceName;
  diagnostic.code = item.rule_id;
  diagnostic.relatedInformation = [new vscode.DiagnosticRelatedInformation(new vscode.Location(document.uri, rangeFor(document, item)), item.excerpt)];
  return diagnostic;
}

function tooltip(report: LintReport): vscode.MarkdownString {
  const summary = report.summary;
  const markdown = new vscode.MarkdownString();
  markdown.appendMarkdown(`### JA Biz Lint\n\n`);
  markdown.appendMarkdown(`- 自然度スコア: ${report.naturalness_score} / 100\n`);
  markdown.appendMarkdown(`- 文数 / 形態素数: ${summary.total_sentences} / ${summary.total_tokens}\n`);
  markdown.appendMarkdown(`- 平均文長 / CV: ${summary.avg_sentence_chars.toFixed(1)} / ${summary.sentence_length_cv.toFixed(3)}\n`);
  markdown.appendMarkdown(`- 形式名詞率 / サ変名詞率: ${(summary.formal_noun_ratio * 100).toFixed(1)}% / ${(summary.sahen_noun_ratio * 100).toFixed(1)}%\n`);
  markdown.appendMarkdown(`- Yule's K / 受動態率: ${summary.yules_k.toFixed(1)} / ${(summary.passive_ratio * 100).toFixed(1)}%\n\n`);
  markdown.appendMarkdown("クリックすると現在の文書を再解析します。");
  return markdown;
}

export function activate(context: vscode.ExtensionContext): void {
  const executable = binaryPath(context.extensionUri.fsPath);
  const diagnostics = vscode.languages.createDiagnosticCollection("ja-biz-lint");
  const status = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 95);
  const generations = new Map<string, number>();
  const timers = new Map<string, NodeJS.Timeout>();
  status.command = "ja-biz-lint.analyzeCurrent";

  if (!existsSync(executable)) {
    status.text = "$(error) JA Biz Lint: バイナリなし";
    status.tooltip = executable;
    status.show();
  }

  const analyze = async (document: vscode.TextDocument): Promise<void> => {
    if (!isTarget(document) || !vscode.workspace.getConfiguration("ja-biz-lint", document.uri).get<boolean>("enabled", true)) {
      diagnostics.delete(document.uri);
      if (vscode.window.activeTextEditor?.document.uri.toString() === document.uri.toString()) status.hide();
      return;
    }
    const key = document.uri.toString();
    const generation = (generations.get(key) ?? 0) + 1;
    generations.set(key, generation);
    const version = document.version;
    try {
      const report = await runJaBizLint(executable, document.getText());
      if (document.isClosed || document.version !== version || generations.get(key) !== generation) return;
      diagnostics.set(document.uri, report.diagnostics.map((item) => toDiagnostic(document, item)));
      if (vscode.window.activeTextEditor?.document.uri.toString() !== document.uri.toString()) return;
      const icon = report.naturalness_score >= 85 ? "$(pass)" : report.naturalness_score >= 65 ? "$(warning)" : "$(error)";
      status.text = `${icon} JA Biz Lint: ${report.naturalness_score}`;
      status.tooltip = tooltip(report);
      status.show();
    } catch (error) {
      if (document.version !== version || generations.get(key) !== generation) return;
      diagnostics.delete(document.uri);
      status.text = "$(error) JA Biz Lint: 解析エラー";
      status.tooltip = error instanceof Error ? error.message : String(error);
      status.show();
    }
  };

  const schedule = (document: vscode.TextDocument): void => {
    if (!isTarget(document)) return;
    const key = document.uri.toString();
    const current = timers.get(key);
    if (current) clearTimeout(current);
    const delay = vscode.workspace.getConfiguration("ja-biz-lint", document.uri).get<number>("debounceMs", 400);
    timers.set(key, setTimeout(() => {
      timers.delete(key);
      void analyze(document);
    }, delay));
  };

  const serverPath = join(context.extensionUri.fsPath, "dist", "mcp-server.js");
  if (existsSync(serverPath)) {
    const Definition = (vscode as unknown as {
      McpStdioServerDefinition: new (label: string, command: string, args?: string[], env?: Record<string, string | number | null>, version?: string) => unknown;
    }).McpStdioServerDefinition;
    const provider = vscode.lm as unknown as McpProviderApi;
    context.subscriptions.push(provider.registerMcpServerDefinitionProvider("shunsukef.ja-biz-lint", {
      provideMcpServerDefinitions: () => [new Definition("JA Biz Lint MCP", process.execPath, [serverPath], {
        ELECTRON_RUN_AS_NODE: "1",
        JA_BIZ_LINT_BIN: executable,
      }, context.extension.packageJSON.version as string)],
    }));
  }

  for (const document of vscode.workspace.textDocuments) schedule(document);
  context.subscriptions.push(
    diagnostics,
    status,
    { dispose: () => { for (const timer of timers.values()) clearTimeout(timer); timers.clear(); } },
    vscode.workspace.onDidOpenTextDocument(schedule),
    vscode.workspace.onDidChangeTextDocument((event) => schedule(event.document)),
    vscode.window.onDidChangeActiveTextEditor((editor) => { if (editor) schedule(editor.document); }),
    vscode.workspace.onDidCloseTextDocument((document) => {
      const key = document.uri.toString();
      const timer = timers.get(key);
      if (timer) clearTimeout(timer);
      timers.delete(key);
      generations.delete(key);
      diagnostics.delete(document.uri);
    }),
    vscode.workspace.onDidChangeConfiguration((event) => {
      if (!event.affectsConfiguration("ja-biz-lint")) return;
      for (const document of vscode.workspace.textDocuments) schedule(document);
    }),
    vscode.commands.registerCommand("ja-biz-lint.analyzeCurrent", async () => {
      const document = vscode.window.activeTextEditor?.document;
      if (!document || !isTarget(document)) {
        await vscode.window.showInformationMessage("Markdownまたはプレーンテキストを開いてから解析してください。");
        return;
      }
      await analyze(document);
    }),
  );
}

export function deactivate(): void {}
