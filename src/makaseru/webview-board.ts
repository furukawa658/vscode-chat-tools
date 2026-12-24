import { randomBytes } from "node:crypto";
import * as vscode from "vscode";
import { renderTaskGateBoard, taskGateLeaderboardMarkdown } from "./board-html";
import { readWorkspaceStatus } from "./status";

export interface BoardDatabase {
  workspaceRoot: string;
  databasePath: string;
}

export class TaskGateBoardProvider implements vscode.Disposable {
  private panel?: vscode.WebviewPanel;
  private timer?: NodeJS.Timeout;

  constructor(private readonly databases: BoardDatabase[]) {}

  reveal(): void {
    if (this.panel) {
      this.panel.reveal(vscode.ViewColumn.Active);
      this.refresh();
      return;
    }
    this.panel = vscode.window.createWebviewPanel(
      "taskgate.delegationBoard",
      "TaskGate Delegation Board",
      vscode.ViewColumn.Active,
      { enableScripts: true, retainContextWhenHidden: true },
    );
    this.panel.onDidDispose(() => {
      if (this.timer) clearInterval(this.timer);
      this.timer = undefined;
      this.panel = undefined;
    });
    this.panel.webview.onDidReceiveMessage(async (message: unknown) => {
      if (typeof message !== "object" || !message || !("command" in message) || message.command !== "copyLeaderboardMarkdown") return;
      await vscode.env.clipboard.writeText(taskGateLeaderboardMarkdown(this.readStatuses()));
      void vscode.window.showInformationMessage("TaskGate qualification leaderboard copied as Markdown.");
    });
    this.refresh();
    this.timer = setInterval(() => this.refresh(), 2_000);
  }

  dispose(): void {
    if (this.timer) clearInterval(this.timer);
    this.panel?.dispose();
  }

  private readStatuses() {
    return this.databases.map(({ workspaceRoot, databasePath }) => readWorkspaceStatus(databasePath, workspaceRoot));
  }

  private refresh(): void {
    if (!this.panel) return;
    this.panel.webview.html = renderTaskGateBoard(this.readStatuses(), randomBytes(16).toString("hex"));
  }
}
