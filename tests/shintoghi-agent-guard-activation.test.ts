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
  const state = new Map<string, unknown>();
  let noticeCount = 0;
  const disposables = { dispose() {} };
  const vscode = {
    extensions: {
      getExtension(id: string) {
        return extensionInstalled && ["ShunsukeF.inazuma-pwsh", "ShunsukeF.think-xray", "ShunsukeF.hyogi"].includes(id)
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
    },
    window: {
      createStatusBarItem() {
        return { command: undefined, show() {}, hide() {}, dispose() {} };
      },
      showErrorMessage() {},
      showInformationMessage() {
        noticeCount += 1;
        return Promise.resolve(undefined);
      },
    },
    StatusBarAlignment: { Right: 1 },
    Uri: { file(value: string) { return { fsPath: value }; } },
  };
  const load = (id: string) => {
    if (id === "vscode") return vscode;
    const normalized = id.replaceAll("\\", "/");
    if (normalized.includes("vendor/contexttrim/extension.cjs")) return {
      activate() { activated.push("ContextTrim"); },
      deactivate() { deactivated.push("ContextTrim"); },
    };
    if (normalized.includes("vendor/think-xray/extension.cjs")) return {
      activate() { activated.push("THINK-X-RAY"); },
      deactivate() { deactivated.push("THINK-X-RAY"); },
    };
    if (normalized.includes("vendor/hyogi/extension.cjs")) return {
      activate() { activated.push("Hyogi"); },
      deactivate() { deactivated.push("Hyogi"); },
    };
    return require(id);
  };
  const module = { exports: {} as { activate(context: unknown): void; deactivate(): void } };
  runInNewContext(bundle, {
    module,
    exports: module.exports,
    require: load,
    process,
    console,
    Buffer,
    setTimeout,
    clearTimeout,
  }, { filename: join(extensionRoot, "dist", "extension.js") });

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
  return { activated, deactivated, providers, noticeCount, deactivate: () => module.exports.deactivate() };
}

describe("Shintoghi Agent Guard activation", () => {
  test("activates and deactivates all integrated modules in lifecycle order", () => {
    const result = sandbox(false);
    expect(result.activated).toEqual(["ContextTrim", "THINK-X-RAY", "Hyogi"]);
    expect(result.providers).toContain("hyogi.local");
    result.deactivate();
    expect(result.deactivated).toEqual(["Hyogi", "THINK-X-RAY", "ContextTrim"]);
  });

  test("does not double-register modules when legacy extensions remain installed", () => {
    const result = sandbox(true, 2);
    expect(result.activated).toEqual([]);
    expect(result.providers).not.toContain("hyogi.local");
    expect(result.noticeCount).toBe(1);
  });
});
