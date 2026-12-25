import { randomBytes } from "node:crypto";
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import * as vscode from "vscode";
import { auditText } from "./scanner";
import { auditWorkspaceFiles, SecretGuardWorkspace } from "./workspace";

interface McpProviderApi {
  registerMcpServerDefinitionProvider(id: string, provider: object): vscode.Disposable;
}

interface SecretGuardOptions {
  integrated?: boolean;
  serverFileName?: string;
  providerId?: string;
  updateStatus?: (level: "ready" | "warning" | "error" | "disabled", detail: string) => void;
}

const VAULT_KEY_SECRET = "agentGuardians.secret.vaultKey";
let ghostMaskEnabled = false;

function ensureIgnoreEntry(workspaceRoot: string, fileName: string): void {
  const target = join(workspaceRoot, fileName);
  const entry = ".vscode/agent-guardians.secret.enc*";
  if (!existsSync(target)) return;
  const content = readFileSync(target, "utf8");
  if (!content.split(/\r?\n/).some((line) => line.trim() === entry)) {
    appendFileSync(target, `\n${entry}\n`, "utf8");
  }
}

async function vaultKey(secret: vscode.SecretStorage): Promise<string> {
  const stored = await secret.get(VAULT_KEY_SECRET);
  if (stored) return stored;
  const generated = randomBytes(32).toString("base64");
  await secret.store(VAULT_KEY_SECRET, generated);
  return generated;
}

function createWorkspace(root: string, key: string): SecretGuardWorkspace {
  const config = vscode.workspace.getConfiguration("agentGuardians.secret", vscode.Uri.file(root));
  return new SecretGuardWorkspace(root, key, {
    commandExecutionEnabled: config.get("commandExecution.enabled", false),
    commandAllowlist: config.get<string[]>("commandExecution.allowlist", []),
    commandTimeoutMs: config.get("commandExecution.timeoutMs", 30_000),
    maxAuditFiles: config.get("audit.maxFiles", 2_000),
  });
}

export function activateSecretGuard(context: vscode.ExtensionContext, options: SecretGuardOptions = {}): void {
  const root = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
  let keyPromise: Promise<string> | undefined;
  const getVaultKey = (): Promise<string> => {
    keyPromise ??= vaultKey(context.secrets);
    return keyPromise;
  };

  if (root) {
    ensureIgnoreEntry(root, ".gitignore");
    ensureIgnoreEntry(root, ".copilotignore");
  }

  const status = options.integrated ? undefined : vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 95);
  if (status) {
    status.command = "agentGuardians.secret.toggleGhostMask";
    status.name = "Agent Guardians Secret Guard";
    status.text = "$(lock)";
    status.tooltip = "Secret Guard: Armed. Masks secrets and PII before AI agents read workspace files.";
    status.show();
  }
  const updateStatus = (level: "ready" | "warning" | "error" | "disabled", detail: string): void => {
    options.updateStatus?.(level, detail);
  };

  const maskDecoration = vscode.window.createTextEditorDecorationType({
    backgroundColor: "rgba(160, 35, 35, 0.24)",
    color: "transparent",
    before: {
      contentText: "$(lock) [SECRET SEALED] ",
      color: new vscode.ThemeColor("editorError.foreground"),
      fontWeight: "bold",
    },
  });

  const applyGhostMask = (editor: vscode.TextEditor | undefined) => {
    if (!editor || !root || !ghostMaskEnabled) {
      editor?.setDecorations(maskDecoration, []);
      return;
    }
    const ranges: vscode.Range[] = [];
    for (let lineNumber = 0; lineNumber < editor.document.lineCount; lineNumber += 1) {
      const line = editor.document.lineAt(lineNumber);
      try {
        if (auditText(line.text, root).count > 0) ranges.push(line.range);
      } catch {
        ranges.push(new vscode.Range(line.range.start, line.range.start));
      }
    }
    editor.setDecorations(maskDecoration, ranges);
  };

  const serverPath = join(context.extensionUri.fsPath, "dist", options.serverFileName ?? "mcp-server.js");
  if (root && existsSync(serverPath)) {
    const Definition = (vscode as unknown as {
      McpStdioServerDefinition: new (
        label: string,
        command: string,
        args?: string[],
        env?: Record<string, string | number | null>,
        version?: string,
      ) => unknown;
    }).McpStdioServerDefinition;
    const provider = vscode.lm as unknown as McpProviderApi;
    context.subscriptions.push(provider.registerMcpServerDefinitionProvider(options.providerId ?? "agent-guardians.secret", {
      provideMcpServerDefinitions: async () => {
        const key = await getVaultKey();
        const config = vscode.workspace.getConfiguration("agentGuardians.secret", vscode.Uri.file(root));
        return [new Definition(
          "Secret Guard MCP",
          process.execPath,
          [serverPath, "--workspace", root],
          {
            ELECTRON_RUN_AS_NODE: "1",
            AGENT_GUARDIANS_SECRET_VAULT_KEY: key,
            AGENT_GUARDIANS_SECRET_ALLOW_COMMAND_EXECUTION: config.get("commandExecution.enabled", false) ? "1" : "0",
            AGENT_GUARDIANS_SECRET_COMMAND_ALLOWLIST: JSON.stringify(config.get<string[]>("commandExecution.allowlist", [])),
            AGENT_GUARDIANS_SECRET_COMMAND_TIMEOUT_MS: String(config.get("commandExecution.timeoutMs", 30_000)),
            AGENT_GUARDIANS_SECRET_MAX_AUDIT_FILES: String(config.get("audit.maxFiles", 2_000)),
            AGENT_GUARDIANS_VERSION: String(context.extension.packageJSON.version),
          },
          String(context.extension.packageJSON.version),
        )];
      },
    }));
  }

  context.subscriptions.push(
    ...(status ? [status] : []),
    maskDecoration,
    vscode.window.onDidChangeActiveTextEditor(applyGhostMask),
    vscode.workspace.onDidChangeTextDocument((event) => {
      if (event.document === vscode.window.activeTextEditor?.document) applyGhostMask(vscode.window.activeTextEditor);
    }),
    vscode.commands.registerCommand("agentGuardians.secret.toggleGhostMask", () => {
      ghostMaskEnabled = !ghostMaskEnabled;
      if (status) {
        status.text = ghostMaskEnabled ? "$(eye-closed)" : "$(lock)";
        status.tooltip = ghostMaskEnabled
          ? "Secret Guard: Ghost Masked. Secrets and PII are masked in the active editor."
          : "Secret Guard: Armed. Masks secrets and PII before AI agents read workspace files.";
      }
      updateStatus("ready", ghostMaskEnabled ? "Ghost masking enabled" : "Armed");
      applyGhostMask(vscode.window.activeTextEditor);
    }),
    vscode.commands.registerCommand("agentGuardians.secret.auditWorkspace", async () => {
      if (!root) {
        await vscode.window.showWarningMessage("Secret Guard requires an open workspace.");
        return;
      }
      try {
        const config = vscode.workspace.getConfiguration("agentGuardians.secret", vscode.Uri.file(root));
        const report = auditWorkspaceFiles(root, ".", config.get("audit.maxFiles", 2_000));
        updateStatus(report.totalFilesWithSecrets > 0 ? "warning" : "ready", `${report.totalFilesWithSecrets} file(s) contain unsealed values`);
        void vscode.window.showInformationMessage(`Secret Guard audit found unsealed values in ${report.totalFilesWithSecrets} file(s).`);
      } catch (error) {
        updateStatus("error", error instanceof Error ? error.message : String(error));
        void vscode.window.showErrorMessage(`Secret Guard audit failed: ${error instanceof Error ? error.message : String(error)}`);
      }
    }),
    vscode.commands.registerCommand("agentGuardians.secret.purgeVault", async () => {
      if (!root) {
        await vscode.window.showWarningMessage("Secret Guard requires an open workspace.");
        return;
      }
      const choice = await vscode.window.showWarningMessage(
        "Purge all local Secret Guard placeholder mappings? Existing placeholders will no longer resolve until files are sealed again.",
        { modal: true },
        "Purge Secret Guard Vault",
      );
      if (choice !== "Purge Secret Guard Vault") return;
      const key = await getVaultKey();
      const operation = createWorkspace(root, key);
      try {
        operation.purgeVault();
        updateStatus("ready", "Vault purged");
        await vscode.window.showInformationMessage("Secret Guard local vault purged. Restart the Secret Guard MCP server before continuing.");
      } finally {
        operation.close();
      }
    }),
  );

  applyGhostMask(vscode.window.activeTextEditor);
  updateStatus("ready", "Armed");

  const onboardingKey = "agentGuardians.secret.initialAuditOffered";
  if (root && context.globalState.get<boolean>(onboardingKey) !== true) {
    void context.globalState.update(onboardingKey, true).then(async () => {
      const choice = await vscode.window.showInformationMessage(
        "Run a one-time Secret Guard audit to count files with unsealed values? Counts and types are shown; secret values are never displayed.",
        "Run Audit",
        "Later",
      );
      if (choice === "Run Audit") await vscode.commands.executeCommand("agentGuardians.secret.auditWorkspace");
    });
  }
}

export function activate(context: vscode.ExtensionContext): void {
  activateSecretGuard(context);
}

export function deactivate(): void {
  ghostMaskEnabled = false;
}
