import { randomBytes } from "node:crypto";
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import * as vscode from "vscode";
import { auditText } from "./scanner";
import { auditWorkspaceFiles, KagiWorkspace } from "./workspace";

interface McpProviderApi {
  registerMcpServerDefinitionProvider(id: string, provider: object): vscode.Disposable;
}

const VAULT_KEY_SECRET = "kagi.vaultKey";
let ghostMaskEnabled = false;

function ensureIgnoreEntry(workspaceRoot: string, fileName: string): void {
  const target = join(workspaceRoot, fileName);
  const entry = ".vscode/kagi.vault.enc*";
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

function createWorkspace(root: string, key: string): KagiWorkspace {
  const config = vscode.workspace.getConfiguration("kagi", vscode.Uri.file(root));
  return new KagiWorkspace(root, key, {
    commandExecutionEnabled: config.get("commandExecution.enabled", false),
    commandAllowlist: config.get<string[]>("commandExecution.allowlist", []),
    commandTimeoutMs: config.get("commandExecution.timeoutMs", 30_000),
    maxAuditFiles: config.get("audit.maxFiles", 2_000),
  });
}

export function activate(context: vscode.ExtensionContext): void {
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

  const status = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 95);
  status.command = "kagi.toggleGhostMask";
  status.name = "Kagi Secret Guard";
  status.text = "$(lock)";
  status.tooltip = "Kagi: Armed. Masks secrets and PII before AI agents read workspace files.";
  status.show();

  const maskDecoration = vscode.window.createTextEditorDecorationType({
    backgroundColor: "rgba(160, 35, 35, 0.24)",
    color: "transparent",
    before: {
      contentText: "$(lock) [KAGI SEALED] ",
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

  const serverPath = join(context.extensionUri.fsPath, "dist", "mcp-server.js");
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
    context.subscriptions.push(provider.registerMcpServerDefinitionProvider("shunsukef.kagi-secret-guard-mcp", {
      provideMcpServerDefinitions: async () => {
        if (process.env.KAGI_SKIP_MCP_PROVIDER === "1") return [];
        const key = await getVaultKey();
        const config = vscode.workspace.getConfiguration("kagi", vscode.Uri.file(root));
        return [new Definition(
          "Kagi Secret Guard MCP",
          process.execPath,
          [serverPath, "--workspace", root],
          {
            ELECTRON_RUN_AS_NODE: "1",
            KAGI_VAULT_KEY: key,
            KAGI_ALLOW_COMMAND_EXECUTION: config.get("commandExecution.enabled", false) ? "1" : "0",
            KAGI_COMMAND_ALLOWLIST: JSON.stringify(config.get<string[]>("commandExecution.allowlist", [])),
            KAGI_COMMAND_TIMEOUT_MS: String(config.get("commandExecution.timeoutMs", 30_000)),
            KAGI_MAX_AUDIT_FILES: String(config.get("audit.maxFiles", 2_000)),
          },
          "0.1.0",
        )];
      },
    }));
  }

  context.subscriptions.push(
    status,
    maskDecoration,
    vscode.window.onDidChangeActiveTextEditor(applyGhostMask),
    vscode.workspace.onDidChangeTextDocument((event) => {
      if (event.document === vscode.window.activeTextEditor?.document) applyGhostMask(vscode.window.activeTextEditor);
    }),
    vscode.commands.registerCommand("kagi.toggleGhostMask", () => {
      ghostMaskEnabled = !ghostMaskEnabled;
      status.text = ghostMaskEnabled ? "$(eye-closed)" : "$(lock)";
      status.tooltip = ghostMaskEnabled
        ? "Kagi: Ghost Masked. Secrets and PII are masked in the active editor."
        : "Kagi: Armed. Masks secrets and PII before AI agents read workspace files.";
      applyGhostMask(vscode.window.activeTextEditor);
    }),
    vscode.commands.registerCommand("kagi.auditWorkspace", async () => {
      if (!root) {
        await vscode.window.showWarningMessage("Kagi requires an open workspace.");
        return;
      }
      try {
        const config = vscode.workspace.getConfiguration("kagi", vscode.Uri.file(root));
        const report = auditWorkspaceFiles(root, ".", config.get("audit.maxFiles", 2_000));
        void vscode.window.showInformationMessage(`Kagi audit found unsealed values in ${report.totalFilesWithSecrets} file(s).`);
      } catch (error) {
        void vscode.window.showErrorMessage(`Kagi audit failed: ${error instanceof Error ? error.message : String(error)}`);
      }
    }),
    vscode.commands.registerCommand("kagi.purgeVault", async () => {
      if (!root) {
        await vscode.window.showWarningMessage("Kagi requires an open workspace.");
        return;
      }
      const choice = await vscode.window.showWarningMessage(
        "Purge all local Kagi placeholder mappings? Existing placeholders will no longer resolve until files are sealed again.",
        { modal: true },
        "Purge Kagi Vault",
      );
      if (choice !== "Purge Kagi Vault") return;
      const key = await getVaultKey();
      const operation = createWorkspace(root, key);
      try {
        operation.purgeVault();
        await vscode.window.showInformationMessage("Kagi local vault purged. Restart the Kagi MCP server before continuing.");
      } finally {
        operation.close();
      }
    }),
  );

  applyGhostMask(vscode.window.activeTextEditor);
}

export function deactivate(): void {
  ghostMaskEnabled = false;
}
