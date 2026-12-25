import * as vscode from "vscode";

export type GuardianId = "secret" | "code" | "boundary" | "context" | "reasoning" | "decision" | "issue";
export type GuardianLevel = "ready" | "warning" | "error" | "disabled";

interface GuardianState {
  id: GuardianId;
  label: string;
  level: GuardianLevel;
  detail: string;
}

interface GuardianAction {
  label: string;
  description: string;
  guardian: GuardianId;
  command?: string;
}

const states: GuardianState[] = [
  { id: "secret", label: "Secret Guard", level: "ready", detail: "Ready" },
  { id: "code", label: "Code Guard", level: "ready", detail: "Ready" },
  { id: "boundary", label: "Boundary Guard", level: "ready", detail: "Ready" },
  { id: "context", label: "Context Guard", level: "ready", detail: "Ready" },
  { id: "reasoning", label: "Reasoning Guard", level: "ready", detail: "Ready" },
  { id: "decision", label: "Decision Guard", level: "ready", detail: "Ready" },
  { id: "issue", label: "Issue Readiness Guard", level: "ready", detail: "Ready" },
];

const actions: GuardianAction[] = [
  { label: "$(shield) Enable Copilot Enforcement", description: "Block secret-file reads, destructive commands, and repeated failures", guardian: "secret", command: "agentGuardians.installCopilotHooks" },
  { label: "$(graph) Defense Report", description: "Review operations stopped by Agent Guardians", guardian: "context", command: "agentGuardians.showDefenseReport" },
  { label: "$(lock) Secret Guard", description: "Audit the workspace for unsealed secrets", guardian: "secret", command: "agentGuardians.secret.auditWorkspace" },
  { label: "$(search) Code Guard", description: "Scan the active source file", guardian: "code", command: "agentGuardians.code.scanDocument" },
  { label: "$(target) Boundary Guard", description: "Scan boundary coverage in the active file", guardian: "boundary", command: "agentGuardians.boundary.scanDocument" },
  { label: "$(dashboard) Context Guard", description: "Choose the execution gate mode", guardian: "context", command: "agentGuardians.context.selectExecutionGateMode" },
  { label: "$(telescope) Reasoning Guard", description: "Scan the current reasoning trace", guardian: "reasoning", command: "agentGuardians.reasoning.scan" },
  { label: "$(comment-discussion) Decision Guard", description: "Open the AI review monitor", guardian: "decision", command: "agentGuardians.decision.openMonitor" },
  { label: "$(checklist) Issue Readiness Guard", description: "Inspect the active issue draft before it is filed", guardian: "issue", command: "agentGuardians.issue.inspectDraft" },
];

let item: vscode.StatusBarItem | undefined;

function render(): void {
  if (!item) return;
  const active = states.filter((state) => state.level !== "disabled").length;
  const errors = states.filter((state) => state.level === "error").length;
  const warnings = states.filter((state) => state.level === "warning").length;
  if (errors > 0) {
    item.text = `$(shield-x) Guardians ${errors}`;
    item.backgroundColor = new vscode.ThemeColor("statusBarItem.errorBackground");
  } else if (warnings > 0) {
    item.text = `$(shield) Guardians ${warnings}`;
    item.backgroundColor = new vscode.ThemeColor("statusBarItem.warningBackground");
  } else {
    item.text = `$(shield-check) Guardians ${active}/${states.length}`;
    item.backgroundColor = undefined;
  }
  item.tooltip = states.map((state) => `${state.label}: ${state.detail}`).join("\n");
  item.show();
}

export function setGuardianState(id: GuardianId, level: GuardianLevel, detail: string): void {
  const state = states.find((candidate) => candidate.id === id);
  if (!state) return;
  state.level = level;
  state.detail = detail;
  render();
}

export function activateGuardianStatus(context: vscode.ExtensionContext): void {
  item = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 120);
  item.name = "Agent Guardians";
  item.command = "agentGuardians.showStatus";
  context.subscriptions.push(
    item,
    vscode.commands.registerCommand("agentGuardians.showStatus", async () => {
      const selected = await vscode.window.showQuickPick(actions.map((action) => {
        const state = states.find((candidate) => candidate.id === action.guardian);
        return {
          ...action,
          detail: state?.detail,
        };
      }), {
        title: "Agent Guardians",
        placeHolder: "Choose a Guardian action",
      });
      const command = selected?.guardian === "boundary" && vscode.extensions.getExtension("ShunsukeF.yubisashi")
        ? "yubisashi.scanDocument"
        : selected?.command;
      if (command) await vscode.commands.executeCommand(command);
    }),
  );
  render();
}
