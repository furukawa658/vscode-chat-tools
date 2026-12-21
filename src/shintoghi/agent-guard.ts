import * as vscode from "vscode";
import path from "node:path";

interface ExtensionModule {
  activate(context: vscode.ExtensionContext): unknown;
  deactivate?(): unknown;
}

interface McpStdioDefinitionConstructor {
  new (label: string, command: string, args?: string[], env?: Record<string, string | number | null>, version?: string): unknown;
}

interface McpProviderApi {
  registerMcpServerDefinitionProvider(id: string, provider: object): vscode.Disposable;
}

const activeModules: ExtensionModule[] = [];

const integratedModules = [
  {
    label: "ContextTrim",
    standaloneId: "ShunsukeF.inazuma-pwsh",
    modulePath: path.join("vendor", "contexttrim", "extension.cjs"),
  },
  {
    label: "THINK-X-RAY",
    standaloneId: "ShunsukeF.think-xray",
    modulePath: path.join("vendor", "think-xray", "extension.cjs"),
  },
  {
    label: "Hyogi",
    standaloneId: "ShunsukeF.hyogi",
    modulePath: path.join("vendor", "hyogi", "extension.cjs"),
  },
] as const;

function loadModule(extensionRoot: string, relativePath: string): ExtensionModule {
  const modulePath = path.join(extensionRoot, relativePath);
  const loaded = require(modulePath) as ExtensionModule;
  if (typeof loaded.activate !== "function") {
    throw new Error(`${relativePath} does not export activate(context)`);
  }
  return loaded;
}

function contextForThinkXray(context: vscode.ExtensionContext): vscode.ExtensionContext {
  const redirected = path.join(context.extensionPath, "vendor", "think-xray", "mcp.cjs");
  const original = context.asAbsolutePath.bind(context);
  const proxy = Object.create(context) as vscode.ExtensionContext;
  Object.defineProperty(proxy, "asAbsolutePath", {
    value(relativePath: string): string {
      return path.normalize(relativePath) === path.normalize(path.join("dist", "mcp.cjs"))
        ? redirected
        : original(relativePath);
    },
  });
  return proxy;
}

function registerHyogiMcp(context: vscode.ExtensionContext): void {
  const Definition = (vscode as unknown as { McpStdioServerDefinition: McpStdioDefinitionConstructor }).McpStdioServerDefinition;
  const serverPath = path.join(context.extensionPath, "vendor", "hyogi", "mcp-server.cjs");
  const provider = {
    provideMcpServerDefinitions() {
      return [new Definition(
        "Hyogi AI Council",
        process.execPath,
        [serverPath],
        { ELECTRON_RUN_AS_NODE: "1" },
        String(context.extension.packageJSON.version),
      )];
    },
  };
  const lm = vscode.lm as unknown as McpProviderApi;
  context.subscriptions.push(lm.registerMcpServerDefinitionProvider("hyogi.local", provider));
}

function activateModule(context: vscode.ExtensionContext, specification: typeof integratedModules[number], moduleContext = context): void {
  if (vscode.extensions.getExtension(specification.standaloneId)) return;
  const loaded = loadModule(context.extensionPath, specification.modulePath);
  loaded.activate(moduleContext);
  activeModules.push(loaded);
}

export function activateContextTrim(context: vscode.ExtensionContext): void {
  activateModule(context, integratedModules[0]);
}

export function activateThinkXray(context: vscode.ExtensionContext): void {
  activateModule(context, integratedModules[1], contextForThinkXray(context));
}

export function activateHyogi(context: vscode.ExtensionContext): void {
  activateModule(context, integratedModules[2]);
  if (!vscode.extensions.getExtension(integratedModules[2].standaloneId)) registerHyogiMcp(context);
}

export function activateAgentGuard(context: vscode.ExtensionContext): void {
  const activators = [activateContextTrim, activateThinkXray, activateHyogi];
  const skipped = integratedModules.filter((item) => vscode.extensions.getExtension(item.standaloneId)).map((item) => item.label);

  for (const activate of activators) {
    try {
      activate(context);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      void vscode.window.showErrorMessage(`AGENT GUARD could not activate an integrated module: ${message}`);
    }
  }

  if (skipped.length > 0) {
    const signature = skipped.join("|");
    const noticeKey = "agentGuard.legacyNoticeSignature";
    if (context.globalState.get<string>(noticeKey) !== signature) {
      void context.globalState.update(noticeKey, signature);
      void vscode.window.showInformationMessage(
        `AGENT GUARD detected legacy extensions: ${skipped.join(", ")}. Integrated modules are paused; uninstall the legacy extensions to use the single Shintoghi installation.`,
        "Open Extensions",
      ).then((selection) => {
        if (selection === "Open Extensions") {
          void vscode.commands.executeCommand("workbench.extensions.action.showInstalledExtensions");
        }
      });
    }
  }
}

export function deactivateAgentGuard(): void {
  for (const module of activeModules.splice(0).reverse()) {
    try {
      module.deactivate?.();
    } catch {
      // Extension host shutdown must continue when an integrated module cannot dispose cleanly.
    }
  }
}
