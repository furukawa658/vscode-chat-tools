import * as vscode from "vscode";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { binaryPath, runJaBizLint, scalarColumnToUtf16, type DiagnosticItem, type LintOptions, type LintProfile, type LintReport, type TextFix } from "./runtime";

interface McpProviderApi {
  registerMcpServerDefinitionProvider(id: string, provider: object): vscode.Disposable;
}

const sourceName = "JA Biz Lint";
const diagnosticFixes = new WeakMap<vscode.Diagnostic, TextFix>();
const documentFixes = new Map<string, TextFix[]>();

interface ExtensionSettings extends LintOptions {
  targetScore: number;
}

function settingsFor(document?: vscode.TextDocument): ExtensionSettings {
  const configuration = vscode.workspace.getConfiguration("ja-biz-lint", document?.uri);
  return {
    profile: configuration.get<LintProfile>("profile", "business"),
    disabledRules: configuration.get<string[]>("disabledRules", []),
    customDictionary: configuration.get<string[]>("customDictionary", []),
    targetScore: configuration.get<number>("targetScore", 80),
  };
}

function isTarget(document: vscode.TextDocument): boolean {
  return document.uri.scheme === "file" && (document.languageId === "markdown" || document.languageId === "plaintext");
}

function rangeFor(document: vscode.TextDocument, item: DiagnosticItem): vscode.Range {
  const lineIndex = Math.max(0, Math.min(item.line - 1, document.lineCount - 1));
  const line = document.lineAt(lineIndex).text;
  if (item.fix) {
    return new vscode.Range(
      lineIndex,
      Math.min(line.length, item.fix.start_column),
      lineIndex,
      Math.min(line.length, Math.max(item.fix.start_column + 1, item.fix.end_column)),
    );
  }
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
  if (item.fix) diagnosticFixes.set(diagnostic, item.fix);
  return diagnostic;
}

class JaBizLintCodeActionProvider implements vscode.CodeActionProvider {
  public static readonly providedCodeActionKinds = [vscode.CodeActionKind.QuickFix];

  provideCodeActions(document: vscode.TextDocument, _range: vscode.Range, context: vscode.CodeActionContext): vscode.CodeAction[] {
    const actions: vscode.CodeAction[] = [];
    for (const diagnostic of context.diagnostics) {
      if (diagnostic.source !== sourceName) continue;
      const fix = diagnosticFixes.get(diagnostic);
      if (fix) {
        const action = new vscode.CodeAction(fix.label, vscode.CodeActionKind.QuickFix);
        action.edit = new vscode.WorkspaceEdit();
        action.edit.replace(document.uri, new vscode.Range(fix.line - 1, fix.start_column, fix.line - 1, fix.end_column), fix.replacement);
        action.diagnostics = [diagnostic];
        action.isPreferred = true;
        actions.push(action);
      }
      const ruleId = String(diagnostic.code ?? "");
      if (ruleId) {
        const action = new vscode.CodeAction(`JA Biz Lint: この行の${ruleId}を無視`, vscode.CodeActionKind.QuickFix);
        action.edit = new vscode.WorkspaceEdit();
        action.edit.insert(document.uri, new vscode.Position(diagnostic.range.start.line, 0), `<!-- ja-biz-lint-disable-next-line ${ruleId} -->\n`);
        action.diagnostics = [diagnostic];
        actions.push(action);
      }
    }
    if ((documentFixes.get(document.uri.toString())?.length ?? 0) > 1) {
      const action = new vscode.CodeAction("JA Biz Lint: 修正可能な問題をすべて修正", vscode.CodeActionKind.QuickFix);
      action.command = { command: "ja-biz-lint.fixAll", title: "JA Biz Lint: Fix All" };
      actions.push(action);
    }
    return actions;
  }
}

function tooltip(report: LintReport, settings: ExtensionSettings): vscode.MarkdownString {
  const summary = report.summary;
  const markdown = new vscode.MarkdownString();
  markdown.appendMarkdown(`### JA Biz Lint\n\n`);
  markdown.appendMarkdown(`- 自然度スコア: ${report.naturalness_score} / ${settings.targetScore}\n`);
  markdown.appendMarkdown(`- プロファイル: ${settings.profile}\n`);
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
      const settings = settingsFor(document);
      const report = await runJaBizLint(executable, document.getText(), settings);
      if (document.isClosed || document.version !== version || generations.get(key) !== generation) return;
      diagnostics.set(document.uri, report.diagnostics.map((item) => toDiagnostic(document, item)));
      documentFixes.set(document.uri.toString(), report.diagnostics.flatMap((item) => item.fix ? [item.fix] : []));
      if (vscode.window.activeTextEditor?.document.uri.toString() !== document.uri.toString()) return;
      const icon = report.naturalness_score >= settings.targetScore ? "$(pass)" : "$(warning)";
      status.text = `${icon} JA Biz Lint: ${report.naturalness_score}/${settings.targetScore}`;
      status.tooltip = tooltip(report, settings);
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
    documentFixes.delete(key);
    diagnostics.delete(document.uri);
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
      provideMcpServerDefinitions: () => {
        const settings = settingsFor();
        return [new Definition("JA Biz Lint MCP", process.execPath, [serverPath], {
          ELECTRON_RUN_AS_NODE: "1",
          JA_BIZ_LINT_BIN: executable,
          JA_BIZ_LINT_PROFILE: settings.profile,
          JA_BIZ_LINT_DISABLED_RULES: settings.disabledRules.join(","),
          JA_BIZ_LINT_CUSTOM_DICTIONARY: settings.customDictionary.join(","),
          JA_BIZ_LINT_TARGET_SCORE: String(settings.targetScore),
        }, context.extension.packageJSON.version as string)];
      },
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
      documentFixes.delete(document.uri.toString());
    }),
    vscode.workspace.onDidChangeConfiguration((event) => {
      if (!event.affectsConfiguration("ja-biz-lint")) return;
      for (const document of vscode.workspace.textDocuments) schedule(document);
    }),
    vscode.languages.registerCodeActionsProvider(
      [{ language: "markdown", scheme: "file" }, { language: "plaintext", scheme: "file" }],
      new JaBizLintCodeActionProvider(),
      { providedCodeActionKinds: JaBizLintCodeActionProvider.providedCodeActionKinds },
    ),
    vscode.commands.registerCommand("ja-biz-lint.analyzeCurrent", async () => {
      const document = vscode.window.activeTextEditor?.document;
      if (!document || !isTarget(document)) {
        await vscode.window.showInformationMessage("Markdownまたはプレーンテキストを開いてから解析してください。");
        return;
      }
      await analyze(document);
    }),
    vscode.commands.registerCommand("ja-biz-lint.fixAll", async () => {
      const editor = vscode.window.activeTextEditor;
      if (!editor) return;
      const fixes = [...(documentFixes.get(editor.document.uri.toString()) ?? [])].sort((left, right) =>
        left.line === right.line ? right.start_column - left.start_column : right.line - left.line
      );
      const edit = new vscode.WorkspaceEdit();
      for (const fix of fixes) {
        edit.replace(editor.document.uri, new vscode.Range(fix.line - 1, fix.start_column, fix.line - 1, fix.end_column), fix.replacement);
      }
      if (fixes.length > 0 && await vscode.workspace.applyEdit(edit)) {
        const key = editor.document.uri.toString();
        const timer = timers.get(key);
        if (timer) clearTimeout(timer);
        timers.delete(key);
        await analyze(editor.document);
      }
    }),
  );
}

export function deactivate(): void {}
