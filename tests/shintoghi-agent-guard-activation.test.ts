import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { runInNewContext } from "node:vm";

const require = createRequire(import.meta.url);
const root = join(import.meta.dir, "..");
const extensionRoot = join(root, "extensions", "shintoghi");
const bundle = readFileSync(join(extensionRoot, "dist", "extension.js"), "utf8");

function sandbox(extensionInstalled: boolean, activationCount = 1) {
  const activated: string[] = [];
  const deactivated: string[] = [];
  const providers: string[] = [];
  const commands: string[] = [];
  const state = new Map<string, unknown>();
  let statusItems = 0;
  let noticeCount = 0;
  const activationErrors: string[] = [];
  const disposables = { dispose() {} };
  const vscode = {
    extensions: {
      getExtension(id: string) {
        return extensionInstalled && ["ShunsukeF.inazuma-pwsh", "ShunsukeF.think-xray", "ShunsukeF.hyogi", "ShunsukeF.kagi-secret-guard", "ShunsukeF.yubisashi"].includes(id)
          ? { id }
          : undefined;
      },
    },
    McpStdioServerDefinition: class {
      label: string;
      command: string;
      args: string[];
      constructor(label: string, command: string, args: string[] = []) {
        this.label = label;
        this.command = command;
        this.args = args;
      }
    },
    lm: {
      registerMcpServerDefinitionProvider(id: string) {
        providers.push(id);
        return disposables;
      },
    },
    languages: {
      createDiagnosticCollection() {
        return disposables;
      },
      registerHoverProvider() { return disposables; },
      registerCodeActionsProvider() { return disposables; },
      registerCodeLensProvider() { return disposables; },
    },
    window: {
      activeTextEditor: undefined,
      createStatusBarItem() {
        statusItems += 1;
        return { command: undefined, name: undefined, text: undefined, tooltip: undefined, backgroundColor: undefined, show() {}, hide() {}, dispose() {} };
      },
      createTextEditorDecorationType() {
        return { dispose() {} };
      },
      onDidChangeActiveTextEditor() { return disposables; },
      showErrorMessage(message: string) { activationErrors.push(message); },
      showInformationMessage() {
        noticeCount += 1;
        return Promise.resolve(undefined);
      },
    },
    StatusBarAlignment: { Right: 1 },
    CodeActionKind: { QuickFix: "quickfix" },
    ThemeColor: class {},
    Uri: { file(value: string) { return { fsPath: value }; } },
    workspace: {
      workspaceFolders: undefined,
      textDocuments: [],
      getConfiguration() { return { get(_key: string, fallback: unknown) { return fallback; } }; },
      getWorkspaceFolder() { return undefined; },
      createFileSystemWatcher() {
        return {
          onDidCreate() { return disposables; },
          onDidChange() { return disposables; },
          onDidDelete() { return disposables; },
          dispose() {},
        };
      },
      onDidOpenTextDocument() { return disposables; },
      onDidCloseTextDocument() { return disposables; },
      onDidChangeTextDocument() { return disposables; },
      onDidChangeConfiguration() { return disposables; },
      registerTextDocumentContentProvider() { return disposables; },
    },
    commands: {
      registerCommand(id: string) { commands.push(id); return disposables; },
      executeCommand() { return Promise.resolve(); },
    },
  };
  const load = (id: string) => {
    if (id === "vscode") return vscode;
    const normalized = id.replaceAll("\\", "/");
    if (normalized.includes("vendor/contexttrim/extension.cjs")) return {
      activate() { activated.push("Context Guard"); },
      deactivate() { deactivated.push("Context Guard"); },
    };
    if (normalized.includes("vendor/think-xray/extension.cjs")) return {
      activate() { activated.push("Reasoning Guard"); },
      deactivate() { deactivated.push("Reasoning Guard"); },
    };
    if (normalized.includes("vendor/hyogi/extension.cjs")) return {
      activate() { activated.push("Decision Guard"); },
      deactivate() { deactivated.push("Decision Guard"); },
    };
    return require(id);
  };
  const module = { exports: {} as { activate(context: unknown): void; deactivate(): void } };
  const bundlePath = join(extensionRoot, "dist", "extension.js");
  runInNewContext(bundle, {
    module,
    exports: module.exports,
    require: load,
    process,
    console,
    Buffer,
    setTimeout,
    clearTimeout,
    __filename: bundlePath,
    __dirname: join(extensionRoot, "dist"),
  }, { filename: bundlePath });

  const context = {
    extensionPath: extensionRoot,
    extensionUri: { fsPath: join(extensionRoot, "missing-binary-fixture") },
    extension: { packageJSON: { version: "1.0.0" } },
    subscriptions: [],
    globalState: {
      get(key: string) { return state.get(key); },
      async update(key: string, value: unknown) { state.set(key, value); },
    },
    globalStorageUri: { fsPath: extensionRoot },
    storageUri: undefined,
    asAbsolutePath(relativePath: string) { return join(extensionRoot, relativePath); },
  };
  for (let index = 0; index < activationCount; index += 1) module.exports.activate(context);
  return { activated, deactivated, providers, commands, statusItems, noticeCount, activationErrors, deactivate: () => module.exports.deactivate() };
}

describe("Agent Guardians activation", () => {
  test("activates and deactivates all integrated modules with one status item", () => {
    const result = sandbox(false);
    expect(result.activated).toEqual(["Context Guard", "Reasoning Guard", "Decision Guard"]);
    expect(result.providers).toContain("agent-guardians.decision");
    expect(result.commands).toContain("agentGuardians.showStatus");
    expect(result.activationErrors.filter((message) => message.includes("integrated Guard"))).toEqual([]);
    expect(result.commands).toContain("agentGuardians.boundary.scanDocument");
    expect(result.commands.filter((command) => command === "agentGuardians.issue.inspectDraft")).toHaveLength(1);
    expect(result.providers.filter((provider) => provider === "agent-guardians.issue")).toHaveLength(1);
    expect(result.statusItems).toBe(1);
    result.deactivate();
    expect(result.deactivated).toEqual(["Decision Guard", "Reasoning Guard", "Context Guard"]);
  });

  test("does not double-register modules when legacy extensions remain installed", () => {
    const result = sandbox(true, 2);
    expect(result.activated).toEqual([]);
    expect(result.providers).not.toContain("agent-guardians.decision");
    expect(result.commands).not.toContain("agentGuardians.boundary.scanDocument");
    expect(result.noticeCount).toBe(1);
  });
});
