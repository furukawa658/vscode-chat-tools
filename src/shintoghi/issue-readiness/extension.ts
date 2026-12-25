import { existsSync, lstatSync, mkdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import * as vscode from "vscode";
import { isInside } from "./body-file";
import { analyzeIssue, type IssueReadinessAnalysis } from "./core";
import { splitFrontMatter } from "./parser";
import { loadProjectPolicy } from "./policy";
import { composeDraft } from "./rewrite";
import type { DraftAddition, IssueReadinessResult, ReadinessFinding } from "./types";

type GuardianLevel = "ready" | "warning" | "error" | "disabled";

interface Draft {
  document: vscode.TextDocument;
  range: vscode.Range;
  version: number;
  text: string;
  title: string;
  body: string;
}

const SCHEME = "agent-guardians-issue";
const HOOK_NAME = "agent-guardians-issue-readiness";
const ICONS: Record<ReadinessFinding["level"], string> = { blocker: "$(error)", warning: "$(warning)", question: "$(question)" };

export function hookConfiguration(): string {
  return `${JSON.stringify({
    version: 1,
    hooks: {
      preToolUse: [{ type: "command", command: `node .github/hooks/${HOOK_NAME}.cjs`, cwd: ".", timeoutSec: 10 }],
    },
  }, null, 2)}\n`;
}

function writeAtomically(target: string, content: Buffer | string): void {
  if (existsSync(target) && lstatSync(target).isSymbolicLink()) throw new Error(`${basename(target)} is a symbolic link.`);
  const temporary = `${target}.${process.pid}.${Date.now()}.tmp`;
  try {
    writeFileSync(temporary, content);
    renameSync(temporary, target);
  } finally {
    rmSync(temporary, { force: true });
  }
}

/** リンクでワークスペース外へ書き出さないことを、作成前の実在ディレクトリで確認する */
function ensureDirectoryInside(root: string, directory: string): void {
  let existing = directory;
  while (!existsSync(existing)) existing = dirname(existing);
  if (!isInside(realpathSync.native(root), realpathSync.native(existing))) throw new Error(".github/hooks resolves outside the workspace folder.");
  mkdirSync(directory, { recursive: true });
}

export function activateIssueReadinessGuard(context: vscode.ExtensionContext, updateStatus: (level: GuardianLevel, detail: string) => void): void {
  const previews = new Map<string, string>();
  let previewSequence = 0;
  let lastResult: IssueReadinessResult | undefined;

  const enabled = () => vscode.workspace.getConfiguration("agentGuardians.issue").get<boolean>("enabled", true);
  const refreshEnabled = () => updateStatus(enabled() ? "ready" : "disabled", enabled() ? "Ready" : "Disabled by setting");

  const showDiff = async (before: string, after: string, title: string): Promise<void> => {
    previewSequence += 1;
    const uri = (side: string, content: string) => {
      const path = `/${previewSequence}/${side}.md`;
      previews.set(path, content);
      return vscode.Uri.from({ scheme: SCHEME, path });
    };
    await vscode.commands.executeCommand("vscode.diff", uri("original", before), uri("proposed", after), title, { preview: true });
  };

  const pickSource = async (): Promise<{ document: vscode.TextDocument; range: vscode.Range } | undefined> => {
    const editor = vscode.window.activeTextEditor;
    const full = (document: vscode.TextDocument) => new vscode.Range(new vscode.Position(0, 0), document.positionAt(document.getText().length));
    if (editor && editor.document.uri.scheme !== SCHEME) {
      if (!editor.selection.isEmpty) {
        // 行の途中へ追記しないよう、選択は行単位に広げる
        const { start, end } = editor.selection;
        return {
          document: editor.document,
          range: new vscode.Range(new vscode.Position(start.line, 0), end.character === 0 ? end : editor.document.lineAt(end.line).range.end),
        };
      }
      if (["markdown", "plaintext"].includes(editor.document.languageId)) return { document: editor.document, range: full(editor.document) };
    }
    const selected = await vscode.window.showOpenDialog({ canSelectMany: false, filters: { Markdown: ["md", "markdown", "txt"] }, openLabel: "Inspect issue draft" });
    if (!selected?.[0]) return undefined;
    const document = await vscode.workspace.openTextDocument(selected[0]);
    await vscode.window.showTextDocument(document);
    return { document, range: full(document) };
  };

  const readDraft = async (): Promise<Draft | undefined> => {
    const source = await pickSource();
    if (!source) return undefined;
    const text = source.document.getText(source.range);
    const frontMatter = splitFrontMatter(text);
    let title = frontMatter.title;
    let body = frontMatter.body;
    const heading = /^\s*#[ \t]+([^\r\n]*)(?:\r?\n)?/.exec(body);
    if (heading?.[1].trim()) {
      title ??= heading[1].trim();
      body = body.slice(heading[0].length);
    }
    if (title === undefined) {
      title = await vscode.window.showInputBox({ title: "Issue Readiness Guard", prompt: "Issue title (leave empty if not decided)" });
      if (title === undefined) return undefined;
    }
    return { ...source, version: source.document.version, text, title, body };
  };

  const analyze = (draft: Draft): IssueReadinessAnalysis | undefined => {
    if (!enabled()) {
      void vscode.window.showInformationMessage("Issue Readiness Guard is disabled by agentGuardians.issue.enabled.");
      return undefined;
    }
    try {
      const folder = vscode.workspace.getWorkspaceFolder(draft.document.uri) ?? vscode.workspace.workspaceFolders?.[0];
      const project = folder ? loadProjectPolicy(folder.uri.fsPath) : { policy: {} };
      if (project.warning) void vscode.window.showWarningMessage(`Issue Readiness Guard: ${project.warning}`);
      if (project.policy.enabled === false) {
        updateStatus("disabled", "Disabled by .agent-guardians.json");
        void vscode.window.showInformationMessage("Issue Readiness Guard is disabled by .agent-guardians.json.");
        return undefined;
      }
      const analysis = analyzeIssue({ title: draft.title, body: draft.body, repositoryPath: ".", policy: project.policy }, draft.text);
      lastResult = analysis.result;
      const count = analysis.result.findings.length;
      updateStatus(analysis.result.level === "ready" ? "ready" : "warning", `Last draft: ${analysis.result.level} (${count} finding${count === 1 ? "" : "s"})`);
      return analysis;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      updateStatus("error", message);
      void vscode.window.showErrorMessage(`Issue Readiness Guard could not inspect the draft: ${message}`);
      return undefined;
    }
  };

  const preview = async (draft: Draft, additions: DraftAddition[]): Promise<void> => {
    if (!additions.length) {
      void vscode.window.showInformationMessage("Issue Readiness Guard has no sections to add. Answer the listed questions in the draft.");
      return;
    }
    await showDiff(draft.text, composeDraft(draft.text, additions), "Issue draft: original ↔ proposed sections");
  };

  const apply = async (draft: Draft, additions: DraftAddition[]): Promise<void> => {
    if (!additions.length) return preview(draft, additions);
    const picked = await vscode.window.showQuickPick(
      additions.map((addition) => ({ label: addition.heading, description: addition.field, picked: true, addition })),
      { canPickMany: true, title: "Select sections to add to the draft" },
    );
    if (!picked?.length) return;
    const selected = picked.map((item) => item.addition);
    await preview(draft, selected);
    const choice = await vscode.window.showInformationMessage(
      `Append ${selected.length} placeholder section(s) to ${basename(draft.document.uri.path)}? Existing text is not changed and nothing is sent to GitHub.`,
      { modal: true },
      "Apply",
    );
    if (choice !== "Apply") return;
    if (draft.document.isClosed || draft.document.version !== draft.version) {
      void vscode.window.showWarningMessage("The draft changed after inspection. Run the command again.");
      return;
    }
    const edit = new vscode.WorkspaceEdit();
    const eol = draft.document.eol === vscode.EndOfLine.CRLF ? "\r\n" : "\n";
    edit.insert(draft.document.uri, draft.range.end, composeDraft(draft.text, selected).slice(draft.text.length).replace(/\r?\n/g, eol));
    await vscode.workspace.applyEdit(edit);
    await vscode.window.showTextDocument(draft.document);
  };

  const copyResult = async (): Promise<void> => {
    if (!lastResult) {
      void vscode.window.showInformationMessage("Issue Readiness Guard has no result yet.");
      return;
    }
    await vscode.env.clipboard.writeText(JSON.stringify(lastResult, null, 2));
    void vscode.window.showInformationMessage("Issue Readiness Guard copied the latest result JSON.");
  };

  const inspect = async (): Promise<void> => {
    const draft = await readDraft();
    const analysis = draft && analyze(draft);
    if (!draft || !analysis) return;
    const { result, additions } = analysis;
    const actions = [
      { label: "$(diff) Preview missing sections", action: () => preview(draft, additions) },
      { label: "$(edit) Apply selected sections", action: () => apply(draft, additions) },
      { label: "$(copy) Copy result JSON", action: copyResult },
    ];
    const selected = await vscode.window.showQuickPick<{ label: string; description?: string; detail?: string; action?: () => Promise<void> }>([
      ...actions,
      ...result.findings.map((finding) => ({
        label: `${ICONS[finding.level]} ${finding.ruleId}`,
        description: finding.field,
        detail: finding.question ? `${finding.message} → ${finding.question}` : finding.message,
      })),
    ], {
      title: `Issue Readiness: ${result.level}`,
      placeHolder: result.level === "ready" ? "No findings. A human still approves the issue." : `${result.findings.length} finding(s)`,
      matchOnDetail: true,
    });
    await selected?.action?.();
  };

  const withAnalysis = async (next: (draft: Draft, additions: DraftAddition[]) => Promise<void>): Promise<void> => {
    const draft = await readDraft();
    const analysis = draft && analyze(draft);
    if (draft && analysis) await next(draft, analysis.additions);
  };

  const installHook = async (): Promise<void> => {
    const source = join(context.extensionPath, "dist", "issue-readiness-hook.cjs");
    const folders = vscode.workspace.workspaceFolders ?? [];
    const folder = folders.length > 1 ? await vscode.window.showWorkspaceFolderPick({ placeHolder: "Repository to protect" }) : folders[0];
    if (!folder) {
      if (!folders.length) void vscode.window.showWarningMessage("Open a repository folder before installing the Issue Readiness hook.");
      return;
    }
    try {
      const directory = join(folder.uri.fsPath, ".github", "hooks");
      const configTarget = join(directory, `${HOOK_NAME}.json`);
      const scriptTarget = join(directory, `${HOOK_NAME}.cjs`);
      const script = readFileSync(source);
      const current = existsSync(configTarget) ? readFileSync(configTarget, "utf8") : "";
      await showDiff(current, hookConfiguration(), `.github/hooks/${HOOK_NAME}.json`);
      const choice = await vscode.window.showInformationMessage(
        `Write ${HOOK_NAME}.json and ${HOOK_NAME}.cjs to .github/hooks in ${folder.name}?`,
        { modal: true, detail: "The hook checks gh issue create and gh issue edit before they run. It requires Node.js. If the hook times out, Copilot continues with its normal permission flow." },
        "Install Hook",
      );
      if (choice !== "Install Hook") return;
      ensureDirectoryInside(folder.uri.fsPath, directory);
      writeAtomically(scriptTarget, script);
      writeAtomically(configTarget, hookConfiguration());
      void vscode.window.showInformationMessage("Issue Readiness hook installed. Start a new Copilot session to activate it.");
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      updateStatus("error", message);
      void vscode.window.showErrorMessage(`Issue Readiness hook was not installed: ${message}`);
    }
  };

  const Definition = (vscode as unknown as {
    McpStdioServerDefinition: new (label: string, command: string, args?: string[], env?: Record<string, string | number | null>, version?: string) => unknown;
  }).McpStdioServerDefinition;
  const lm = vscode.lm as unknown as { registerMcpServerDefinitionProvider(id: string, provider: object): vscode.Disposable };
  const version = String(context.extension.packageJSON.version);

  context.subscriptions.push(
    vscode.workspace.registerTextDocumentContentProvider(SCHEME, { provideTextDocumentContent: (uri) => previews.get(uri.path) ?? "" }),
    vscode.workspace.onDidCloseTextDocument((document) => {
      if (document.uri.scheme === SCHEME) previews.delete(document.uri.path);
    }),
    vscode.workspace.onDidChangeConfiguration((event) => {
      if (event.affectsConfiguration("agentGuardians.issue")) refreshEnabled();
    }),
    vscode.commands.registerCommand("agentGuardians.issue.inspectDraft", inspect),
    vscode.commands.registerCommand("agentGuardians.issue.previewRewrite", () => withAnalysis(preview)),
    vscode.commands.registerCommand("agentGuardians.issue.applyRewrite", () => withAnalysis(apply)),
    vscode.commands.registerCommand("agentGuardians.issue.copyResult", copyResult),
    vscode.commands.registerCommand("agentGuardians.issue.installHook", installHook),
    lm.registerMcpServerDefinitionProvider("agent-guardians.issue", {
      provideMcpServerDefinitions: () => [new Definition(
        "Issue Readiness Guard",
        process.execPath,
        [join(context.extensionPath, "dist", "issue-readiness-mcp-server.js"), "--workspace", vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ?? context.extensionPath],
        { ELECTRON_RUN_AS_NODE: "1", AGENT_GUARDIANS_VERSION: version },
        version,
      )],
    }),
  );
  refreshEnabled();
}
