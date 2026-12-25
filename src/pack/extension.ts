import * as vscode from 'vscode';
import { chatLifecycleChoices } from './launcher';

const COMMAND_ID = 'copilotChatTools.openChatLifecycle';

export function activate(context: vscode.ExtensionContext): void {
  const launcherKey = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 102);
  launcherKey.text = '$(history) CHAT LIFECYCLE';
  launcherKey.name = 'Copilot Chat lifecycle launcher';
  launcherKey.command = COMMAND_ID;
  launcherKey.tooltip = 'Open the Tsugi, NightCap, and Ne chat lifecycle launcher.';
  launcherKey.show();

  const openLauncher = vscode.commands.registerCommand(COMMAND_ID, async () => {
    const selected = await vscode.window.showQuickPick(chatLifecycleChoices.map((choice) => ({
      ...choice,
      detail: choice.description,
    })), {
      title: 'Copilot Chat lifecycle',
      placeHolder: 'Hand off, continue, or preserve repeated guidance',
      ignoreFocusOut: true,
    });
    if (!selected) return;

    const extension = vscode.extensions.getExtension(selected.extensionId);
    if (!extension) {
      await vscode.window.showErrorMessage(`${selected.extensionId} is not installed. Reinstall Copilot Chat Power Pack or install the extension separately.`);
      return;
    }

    try {
      await vscode.commands.executeCommand(selected.command);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      await vscode.window.showErrorMessage(`The selected chat workflow could not start: ${message}`);
    }
  });

  context.subscriptions.push(launcherKey, openLauncher);
}

export function deactivate(): void {
  // VS Code disposes all registered resources through the extension context.
}
