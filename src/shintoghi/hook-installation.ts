import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import * as vscode from "vscode";

interface DefenseState {
  blocked?: {
    protectedFile?: number;
    destructiveCommand?: number;
    repeatedFailure?: number;
  };
  updatedAt?: number;
}

const INSTALLED_NOTICE_KEY = "agentGuardians.copilotHooks.installedNotice";
const ONBOARDING_NOTICE_KEY = "agentGuardians.copilotHooks.onboardingOffered";
const REVIEW_NOTICE_KEY = "agentGuardians.copilotHooks.reviewNotice";

function copilotHome(): string {
  return process.env.COPILOT_HOME?.trim() || join(homedir(), ".copilot");
}

function hookDirectory(): string {
  return join(copilotHome(), "hooks");
}

function hookStatePath(): string {
  return join(copilotHome(), "agent-guardians", "hook-state.json");
}

function hookConfig(scriptPath: string): string {
  const command = `node \"${scriptPath.replaceAll('"', '\\"')}\"`;
  return `${JSON.stringify({
    version: 1,
    hooks: {
      preToolUse: [{ type: "command", command, timeoutSec: 10 }],
      postToolUse: [{ type: "command", command, timeoutSec: 10 }],
    },
  }, null, 2)}\n`;
}

function restoreFile(target: string, previous: Buffer | undefined): void {
  rmSync(target, { force: true });
  if (previous !== undefined) writeFileSync(target, previous, { mode: 0o600 });
}

function installFiles(sourceScript: string, installedScript: string, installedConfig: string): void {
  mkdirSync(hookDirectory(), { recursive: true });
  const suffix = `${process.pid}.${Date.now()}`;
  const stagedScript = `${installedScript}.${suffix}.tmp`;
  const stagedConfig = `${installedConfig}.${suffix}.tmp`;
  const previousScript = existsSync(installedScript) ? readFileSync(installedScript) : undefined;
  const previousConfig = existsSync(installedConfig) ? readFileSync(installedConfig) : undefined;
  let scriptReplaced = false;
  let configReplaced = false;
  try {
    copyFileSync(sourceScript, stagedScript);
    writeFileSync(stagedConfig, hookConfig(installedScript), { encoding: "utf8", mode: 0o600 });
    rmSync(installedScript, { force: true });
    renameSync(stagedScript, installedScript);
    scriptReplaced = true;
    rmSync(installedConfig, { force: true });
    renameSync(stagedConfig, installedConfig);
    configReplaced = true;
  } catch (error) {
    try {
      if (configReplaced || existsSync(stagedConfig)) restoreFile(installedConfig, previousConfig);
      if (scriptReplaced || existsSync(stagedScript)) restoreFile(installedScript, previousScript);
    } catch (rollbackError) {
      const detail = rollbackError instanceof Error ? rollbackError.message : String(rollbackError);
      process.stderr.write(`Agent Guardians hook installation rollback failed: ${detail}\n`);
    }
    throw error;
  } finally {
    rmSync(stagedScript, { force: true });
    rmSync(stagedConfig, { force: true });
  }
}

function readDefenseState(): DefenseState | undefined {
  try {
    return JSON.parse(readFileSync(hookStatePath(), "utf8")) as DefenseState;
  } catch {
    return undefined;
  }
}

function totals(state: DefenseState | undefined): { protectedFiles: number; destructiveCommands: number; repeatedFailures: number; total: number } {
  const protectedFiles = state?.blocked?.protectedFile ?? 0;
  const destructiveCommands = state?.blocked?.destructiveCommand ?? 0;
  const repeatedFailures = state?.blocked?.repeatedFailure ?? 0;
  return { protectedFiles, destructiveCommands, repeatedFailures, total: protectedFiles + destructiveCommands + repeatedFailures };
}

function defenseSvg(state: DefenseState | undefined): string {
  const counts = totals(state);
  const updated = state?.updatedAt ? new Date(state.updatedAt).toISOString() : new Date().toISOString();
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="675" viewBox="0 0 1200 675">
  <rect width="1200" height="675" fill="#f4f7f5"/>
  <rect x="54" y="54" width="1092" height="567" rx="16" fill="#ffffff" stroke="#173b35" stroke-width="3"/>
  <text x="108" y="138" font-family="Noto Sans JP, sans-serif" font-size="54" font-weight="700" fill="#173b35">Agent Guardians</text>
  <text x="108" y="192" font-family="Noto Sans JP, sans-serif" font-size="25" fill="#52645f">防御レポート</text>
  <text x="108" y="292" font-family="Noto Sans JP, sans-serif" font-size="110" font-weight="700" fill="#d4573c">${counts.total}</text>
  <text x="108" y="334" font-family="Noto Sans JP, sans-serif" font-size="25" fill="#52645f">停止した操作</text>
  <line x1="420" y1="240" x2="420" y2="526" stroke="#dbe3df" stroke-width="3"/>
  <text x="500" y="286" font-family="Noto Sans JP, sans-serif" font-size="28" fill="#173b35">秘密ファイル読取り</text>
  <text x="1032" y="286" text-anchor="end" font-family="Noto Sans JP, sans-serif" font-size="38" font-weight="700" fill="#173b35">${counts.protectedFiles}</text>
  <text x="500" y="378" font-family="Noto Sans JP, sans-serif" font-size="28" fill="#173b35">破壊的コマンド</text>
  <text x="1032" y="378" text-anchor="end" font-family="Noto Sans JP, sans-serif" font-size="38" font-weight="700" fill="#173b35">${counts.destructiveCommands}</text>
  <text x="500" y="470" font-family="Noto Sans JP, sans-serif" font-size="28" fill="#173b35">同一失敗ループ</text>
  <text x="1032" y="470" text-anchor="end" font-family="Noto Sans JP, sans-serif" font-size="38" font-weight="700" fill="#173b35">${counts.repeatedFailures}</text>
  <text x="108" y="580" font-family="Noto Sans JP, sans-serif" font-size="18" fill="#6f7d79">更新: ${updated}</text>
</svg>`;
}

export function registerCopilotHookCommands(context: vscode.ExtensionContext): void {
  const sourceScript = join(context.extensionUri.fsPath, "dist", "copilot-hook.cjs");
  const installedScript = join(hookDirectory(), "agent-guardians.cjs");
  const installedConfig = join(hookDirectory(), "agent-guardians.json");

  context.subscriptions.push(
    vscode.commands.registerCommand("agentGuardians.installCopilotHooks", async () => {
      if (!existsSync(sourceScript)) {
        await vscode.window.showErrorMessage("Agent Guardians could not find the bundled Copilot hook runtime. Reinstall the extension.");
        return;
      }
      const choice = await vscode.window.showInformationMessage(
        "Install Agent Guardians Copilot hooks in your user profile? The hooks can deny secret-file reads, destructive commands, and repeated failures.",
        { modal: true },
        "Install Hooks",
      );
      if (choice !== "Install Hooks") return;
      try {
        installFiles(sourceScript, installedScript, installedConfig);
      } catch (error) {
        await vscode.window.showErrorMessage(`Agent Guardians could not install Copilot hooks: ${error instanceof Error ? error.message : String(error)}`);
        return;
      }
      await context.globalState.update(INSTALLED_NOTICE_KEY, true);
      const action = await vscode.window.showInformationMessage("Agent Guardians Copilot hooks installed. Start a new Copilot session to activate them.", "Open Customizations");
      if (action === "Open Customizations") await vscode.commands.executeCommand("workbench.action.chat.openCustomization");
    }),
    vscode.commands.registerCommand("agentGuardians.uninstallCopilotHooks", async () => {
      const choice = await vscode.window.showWarningMessage("Remove Agent Guardians user Copilot hooks?", { modal: true }, "Remove Hooks");
      if (choice !== "Remove Hooks") return;
      try {
        rmSync(installedScript, { force: true });
        rmSync(installedConfig, { force: true });
      } catch (error) {
        await vscode.window.showErrorMessage(`Agent Guardians could not remove Copilot hooks: ${error instanceof Error ? error.message : String(error)}`);
        return;
      }
      await context.globalState.update(INSTALLED_NOTICE_KEY, false);
      await vscode.window.showInformationMessage("Agent Guardians Copilot hooks removed. Existing sessions may keep their current hook configuration until restarted.");
    }),
    vscode.commands.registerCommand("agentGuardians.showDefenseReport", async () => {
      const state = readDefenseState();
      const counts = totals(state);
      await vscode.window.showQuickPick([
        { label: `${counts.total}`, description: "Total blocked operations" },
        { label: `${counts.protectedFiles}`, description: "Secret-file reads blocked" },
        { label: `${counts.destructiveCommands}`, description: "Destructive commands blocked" },
        { label: `${counts.repeatedFailures}`, description: "Repeated-failure loops blocked" },
      ], { title: "Agent Guardians defense report", placeHolder: counts.total === 0 ? "No operations have been blocked yet" : "Export a report or inspect a category" });
      if (counts.total === 1 && context.globalState.get(REVIEW_NOTICE_KEY) !== true) {
        const review = await vscode.window.showInformationMessage("Did Agent Guardians prevent a risky action? Review the extension or dismiss this one-time prompt.", "Review", "Dismiss");
        await context.globalState.update(REVIEW_NOTICE_KEY, true);
        if (review === "Review") await vscode.env.openExternal(vscode.Uri.parse("https://marketplace.visualstudio.com/items?itemName=ShunsukeF.shintoghi&ssr=false#review-details"));
      }
    }),
    vscode.commands.registerCommand("agentGuardians.exportDefenseReport", async () => {
      const root = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
      if (!root) {
        await vscode.window.showWarningMessage("Open a workspace to export the Agent Guardians defense report.");
        return;
      }
      const target = join(root, "agent-guardians-defense-report.svg");
      writeFileSync(target, defenseSvg(readDefenseState()), "utf8");
      await vscode.commands.executeCommand("vscode.open", vscode.Uri.file(target));
    }),
  );

  if (
    !existsSync(installedConfig)
    && context.globalState.get<boolean>(INSTALLED_NOTICE_KEY) !== true
    && context.globalState.get<boolean>(ONBOARDING_NOTICE_KEY) !== true
  ) {
    void context.globalState.update(ONBOARDING_NOTICE_KEY, true).then(async () => {
      const choice = await vscode.window.showInformationMessage(
        "Agent Guardians is installed. Enable Copilot hook enforcement to block secret-file reads and destructive agent operations.",
        "Enable Enforcement",
        "Later",
      );
      if (choice === "Enable Enforcement") await vscode.commands.executeCommand("agentGuardians.installCopilotHooks");
    });
  }
}
