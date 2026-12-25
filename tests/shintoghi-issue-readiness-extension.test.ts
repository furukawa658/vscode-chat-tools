import { describe, expect, test } from "bun:test";
import { buildSync } from "esbuild";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { evaluateIssueHook } from "../src/shintoghi/issue-readiness/hook";

const require = createRequire(import.meta.url);
const root = join(import.meta.dir, "..");
const bundled = buildSync({
  entryPoints: [join(root, "src", "shintoghi", "issue-readiness", "extension.ts")],
  bundle: true,
  platform: "node",
  format: "cjs",
  external: ["vscode"],
  write: false,
}).outputFiles[0].text;

function harness(options: { text: string; choose: boolean; workspace?: string }) {
  const commands = new Map<string, () => Promise<void>>();
  const registrations: string[] = [];
  const edits: { offset: number; text: string }[] = [];
  const diffs: string[] = [];
  const statuses: string[] = [];
  const document = {
    uri: { scheme: "file", path: "/draft.md" },
    languageId: "markdown",
    version: 1,
    isClosed: false,
    eol: 1,
    getText: () => options.text,
    positionAt: (offset: number) => ({ offset }),
  };
  const disposable = { dispose() {} };
  const vscode = {
    Position: class { offset = 0; },
    Range: class { constructor(public start: unknown, public end: unknown) {} },
    WorkspaceEdit: class {
      insert(_uri: unknown, position: { offset: number }, text: string) { edits.push({ offset: position.offset, text }); }
    },
    EndOfLine: { LF: 1, CRLF: 2 },
    Uri: { from: (value: unknown) => value },
    McpStdioServerDefinition: class {},
    lm: { registerMcpServerDefinitionProvider(id: string) { registrations.push(id); return disposable; } },
    env: { clipboard: { writeText: async () => {} } },
    workspace: {
      workspaceFolders: options.workspace ? [{ name: "repo", uri: { fsPath: options.workspace } }] : undefined,
      getWorkspaceFolder: () => undefined,
      getConfiguration: () => ({ get: (_key: string, fallback: unknown) => fallback }),
      registerTextDocumentContentProvider: () => disposable,
      onDidCloseTextDocument: () => disposable,
      onDidChangeConfiguration: () => disposable,
      applyEdit: async () => true,
    },
    window: {
      activeTextEditor: { document, selection: { isEmpty: true } },
      showInputBox: async () => "変更",
      showQuickPick: async (items: { addition?: unknown }[]) => (options.choose ? items.filter((item) => item.addition) : undefined),
      showInformationMessage: async (_message: string, detail?: { modal?: boolean }, button?: string) => (options.choose && detail?.modal ? button : undefined),
      showWarningMessage: async () => undefined,
      showErrorMessage: async () => undefined,
      showTextDocument: async () => undefined,
    },
    commands: {
      registerCommand(id: string, handler: () => Promise<void>) { registrations.push(id); commands.set(id, handler); return disposable; },
      executeCommand: async (id: string) => { diffs.push(id); },
    },
  };
  const module = { exports: {} as { activateIssueReadinessGuard(context: unknown, update: (level: string) => void): void } };
  new Function("module", "exports", "require", bundled)(module, module.exports, (id: string) => (id === "vscode" ? vscode : require(id)));
  module.exports.activateIssueReadinessGuard(
    { subscriptions: [], extensionPath: join(root, "extensions", "shintoghi"), extension: { packageJSON: { version: "2.2.0" } } },
    (level) => statuses.push(level),
  );
  return { run: (id: string) => commands.get(id)!(), registrations, edits, diffs, statuses };
}

describe("Issue Readiness VS Code commands", () => {
  test("registers each command and provider once", () => {
    const { registrations } = harness({ text: "", choose: false });
    expect(registrations.sort()).toEqual([
      "agent-guardians.issue",
      "agentGuardians.issue.applyRewrite",
      "agentGuardians.issue.copyResult",
      "agentGuardians.issue.inspectDraft",
      "agentGuardians.issue.installHook",
      "agentGuardians.issue.previewRewrite",
    ]);
  });

  test("does not change the draft when apply is declined", async () => {
    const view = harness({ text: "", choose: false });
    await view.run("agentGuardians.issue.inspectDraft");
    await view.run("agentGuardians.issue.previewRewrite");
    await view.run("agentGuardians.issue.applyRewrite");
    expect(view.edits).toEqual([]);
    expect(view.diffs).toEqual(["vscode.diff"]);
    expect(view.statuses).toContain("warning");
  });

  test("appends only the selected sections after approval", async () => {
    const text = "## 目的\n一覧を速くする。\n";
    const view = harness({ text, choose: true });
    await view.run("agentGuardians.issue.applyRewrite");
    expect(view.edits).toHaveLength(1);
    expect(view.edits[0].offset).toBe(text.length);
    expect(view.edits[0].text).toContain("## 完了条件");
  });

  test("installs a repository hook only after confirmation", async () => {
    const workspace = mkdtempSync(join(tmpdir(), "issue-install-"));
    try {
      mkdirSync(join(workspace, ".git"));
      const config = join(workspace, ".github", "hooks", "agent-guardians-issue-readiness.json");
      await harness({ text: "", choose: false, workspace }).run("agentGuardians.issue.installHook");
      expect(existsSync(config)).toBe(false);
      await harness({ text: "", choose: true, workspace }).run("agentGuardians.issue.installHook");
      const hook = JSON.parse(readFileSync(config, "utf8")).hooks.preToolUse[0];
      expect(hook.cwd).toBe(".");
      writeFileSync(join(workspace, "bad.md"), "x");
      const script = join(workspace, hook.command.replace(/^node /, ""));
      const result = Bun.spawnSync(["node", script, "--dry-run", "gh issue create --title t --body-file bad.md"], { cwd: workspace });
      expect(JSON.parse(result.stdout.toString()).permissionDecision).toBe("deny");
      expect(evaluateIssueHook({ toolName: "bash", toolArgs: { command: "git status" }, cwd: workspace })).toEqual({});
    } finally {
      rmSync(workspace, { recursive: true, force: true });
    }
  }, 30_000);
});
