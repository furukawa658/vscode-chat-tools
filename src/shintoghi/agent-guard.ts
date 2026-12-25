import * as vscode from "vscode";
import path from "node:path";
import { activateSecretGuard } from "../kagi/extension";
import { activateBoundaryGuard } from "../yubisashi/extension";
import { activateIssueReadinessGuard } from "./issue-readiness/extension";
import { setGuardianState } from "./guardian-status";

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
    label: "Context Guard",
    standaloneId: "ShunsukeF.inazuma-pwsh",
    modulePath: path.join("vendor", "contexttrim", "extension.cjs"),
  },
  {
    label: "Reasoning Guard",
    standaloneId: "ShunsukeF.think-xray",
    modulePath: path.join("vendor", "think-xray", "extension.cjs"),
  },
  {
    label: "Decision Guard",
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

function contextForReasoningGuard(context: vscode.ExtensionContext): vscode.ExtensionContext {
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

function registerDecisionMcp(context: vscode.ExtensionContext): void {
  const Definition = (vscode as unknown as { McpStdioServerDefinition: McpStdioDefinitionConstructor }).McpStdioServerDefinition;
  const serverPath = path.join(context.extensionPath, "vendor", "hyogi", "mcp-server.cjs");
  const provider = {
    provideMcpServerDefinitions() {
      return [new Definition(
        "Decision Guard",
        process.execPath,
        [serverPath],
        { ELECTRON_RUN_AS_NODE: "1" },
        String(context.extension.packageJSON.version),
      )];
    },
  };
  const lm = vscode.lm as unknown as McpProviderApi;
  context.subscriptions.push(lm.registerMcpServerDefinitionProvider("agent-guardians.decision", provider));
}

function activateModule(context: vscode.ExtensionContext, specification: typeof integratedModules[number], moduleContext = context): void {
  if (vscode.extensions.getExtension(specification.standaloneId)) return;
  const loaded = loadModule(context.extensionPath, specification.modulePath);
  activeModules.push(loaded);
  loaded.activate(moduleContext);
}

export function activateContextGuard(context: vscode.ExtensionContext): void {
  activateModule(context, integratedModules[0]);
}

export function activateReasoningGuard(context: vscode.ExtensionContext): void {
  activateModule(context, integratedModules[1], contextForReasoningGuard(context));
}

export function activateDecisionGuard(context: vscode.ExtensionContext): void {
  activateModule(context, integratedModules[2]);
  if (!vscode.extensions.getExtension(integratedModules[2].standaloneId)) registerDecisionMcp(context);
  setGuardianState("decision", "ready", "Ready");
}

export function activateSecretGuardModule(context: vscode.ExtensionContext): void {
  if (vscode.extensions.getExtension("ShunsukeF.kagi-secret-guard")) return;
  activateSecretGuard(context, {
    integrated: true,
    serverFileName: "secret-guard-mcp-server.js",
    providerId: "agent-guardians.secret",
    updateStatus: (level, detail) => setGuardianState("secret", level, detail),
  });
}

export function activateBoundaryGuardModule(context: vscode.ExtensionContext): void {
  if (vscode.extensions.getExtension("ShunsukeF.yubisashi")) {
    setGuardianState("boundary", "ready", "Standalone Yubisashi is active");
    return;
  }
  activateBoundaryGuard(context, {
    integrated: true,
    updateStatus: (level, detail) => setGuardianState("boundary", level, detail),
  });
}

export function activateIssueReadinessModule(context: vscode.ExtensionContext): void {
  activateIssueReadinessGuard(context, (level, detail) => setGuardianState("issue", level, detail));
}

export function activateAgentGuard(context: vscode.ExtensionContext): void {
  process.env.AGENT_GUARDIANS_UNIFIED_STATUS = "1";
  const activators = [activateContextGuard, activateReasoningGuard, activateDecisionGuard, activateSecretGuardModule, activateBoundaryGuardModule, activateIssueReadinessModule];
  const skipped = [
    ...integratedModules.filter((item) => vscode.extensions.getExtension(item.standaloneId)).map((item) => item.label),
    ...(vscode.extensions.getExtension("ShunsukeF.kagi-secret-guard") ? ["Secret Guard"] : []),
    ...(vscode.extensions.getExtension("ShunsukeF.yubisashi") ? ["Boundary Guard"] : []),
  ];

  setGuardianState("context", "ready", "Ready");
  setGuardianState("reasoning", "ready", "Ready");
  for (const activate of activators) {
    try {
      activate(context);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      void vscode.window.showErrorMessage(`Agent Guardians could not activate an integrated Guard: ${message}`);
    }
  }

  if (skipped.length > 0) {
    const signature = skipped.join("|");
    const noticeKey = "agentGuard.legacyNoticeSignature";
    if (context.globalState.get<string>(noticeKey) !== signature) {
      void context.globalState.update(noticeKey, signature);
      void vscode.window.showInformationMessage(
        `Agent Guardians detected legacy extensions: ${skipped.join(", ")}. The corresponding integrated Guard is paused; uninstall the legacy extension to use the unified installation.`,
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
  delete process.env.AGENT_GUARDIANS_UNIFIED_STATUS;
  for (const module of activeModules.splice(0).reverse()) {
    try {
      module.deactivate?.();
    } catch {
      // Extension host shutdown must continue when an integrated module cannot dispose cleanly.
    }
  }
}
