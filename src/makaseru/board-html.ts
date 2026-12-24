import type { BoardTaskSummary, QualificationLeaderboardEntry, WorkspaceStatus } from "./status";

const columns: Array<{ title: string; statuses: string[] }> = [
  { title: "Queued", statuses: ["CREATED"] },
  { title: "Active / Plan", statuses: ["PLANNING", "WAITING_PLAN_APPROVAL", "IN_PROGRESS"] },
  { title: "Gate / Review", statuses: ["WAITING_PARENT", "NEEDS_PARENT_REVIEW", "ESCALATED"] },
  { title: "Verified", statuses: ["COMPLETED"] },
];

export function renderTaskGateBoard(statuses: WorkspaceStatus[], nonce: string): string {
  const leaderboard = rankedLeaderboard(statuses.flatMap((status) => status.leaderboard ?? []));
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${escapeHtml(nonce)}';">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>TaskGate Delegation Board</title>
  <style>
    :root { color-scheme: light dark; font-family: var(--vscode-font-family); }
    * { box-sizing: border-box; }
    body { margin: 0; background: var(--vscode-editor-background); color: var(--vscode-foreground); }
    header { display: flex; align-items: center; justify-content: space-between; min-height: 48px; padding: 10px 16px; border-bottom: 1px solid var(--vscode-panel-border); }
    h1 { margin: 0; font-size: 16px; }
    nav { display: flex; gap: 6px; }
    button { border: 1px solid var(--vscode-button-border, transparent); background: var(--vscode-button-secondaryBackground); color: var(--vscode-button-secondaryForeground); padding: 6px 10px; cursor: pointer; }
    main { padding: 14px; }
    .board { display: grid; grid-template-columns: repeat(4, minmax(180px, 1fr)); gap: 10px; min-width: 760px; }
    .board-wrap { overflow-x: auto; }
    .column { min-height: 320px; border: 1px solid var(--vscode-panel-border); }
    .column h2 { margin: 0; padding: 9px 10px; font-size: 12px; text-transform: uppercase; border-bottom: 1px solid var(--vscode-panel-border); }
    .task { padding: 10px; border-bottom: 1px solid var(--vscode-panel-border); overflow-wrap: anywhere; }
    .task strong { display: block; font-size: 12px; margin-bottom: 5px; }
    .meta, .reason { font-family: var(--vscode-editor-font-family); font-size: 11px; color: var(--vscode-descriptionForeground); }
    .reason { margin-top: 6px; color: var(--vscode-errorForeground); }
    .empty { padding: 12px; color: var(--vscode-descriptionForeground); font-size: 12px; }
    table { width: 100%; border-collapse: collapse; margin-top: 12px; font-family: var(--vscode-editor-font-family); font-size: 12px; }
    th, td { padding: 8px; border: 1px solid var(--vscode-panel-border); text-align: left; }
    th { background: var(--vscode-sideBar-background); }
    [hidden] { display: none !important; }
    .toolbar { display: flex; justify-content: space-between; align-items: center; gap: 10px; }
  </style>
</head>
<body>
  <header><h1>TASKGATE // DELEGATION BOARD</h1><nav><button id="board-tab">Board</button><button id="leaderboard-tab">Qualification Leaderboard</button></nav></header>
  <main>
    <section id="board-view" class="board-wrap">
      <div class="board">${columns.map((column) => renderColumn(column.title, statuses, column.statuses)).join("")}</div>
    </section>
    <section id="leaderboard-view" hidden>
      <div class="toolbar"><div>Measured locally from completed three-question suites. No sample scores.</div><button id="copy-markdown">Copy Markdown</button></div>
      ${renderLeaderboard(leaderboard)}
    </section>
  </main>
  <script nonce="${escapeHtml(nonce)}">
    const vscode = acquireVsCodeApi();
    const board = document.getElementById('board-view');
    const leaderboard = document.getElementById('leaderboard-view');
    const selectTab = (tab) => {
      board.hidden = tab !== 'board';
      leaderboard.hidden = tab !== 'leaderboard';
      vscode.setState({ tab });
    };
    document.getElementById('board-tab').addEventListener('click', () => selectTab('board'));
    document.getElementById('leaderboard-tab').addEventListener('click', () => selectTab('leaderboard'));
    document.getElementById('copy-markdown').addEventListener('click', () => vscode.postMessage({ command: 'copyLeaderboardMarkdown' }));
    selectTab(vscode.getState()?.tab ?? 'board');
  </script>
</body>
</html>`;
}

export function taskGateLeaderboardMarkdown(statuses: WorkspaceStatus[]): string {
  const entries = rankedLeaderboard(statuses.flatMap((status) => status.leaderboard ?? []));
  const rows = entries.map((entry, index) =>
    `| #${index + 1} | \`${escapeMarkdown(entry.agentLabel)}\` | ${escapeMarkdown(entry.targetRole)} | ${entry.qualified}/${entry.total} | ${entry.averageScore} | \`${entry.tier}\` |`,
  );
  return [
    "### TaskGate Qualification Scorecard",
    "",
    "Measured locally with TaskGate from completed qualification tasks.",
    "",
    "| Rank | Agent | Role | Qualified | Average | Tier |",
    "| ---: | :--- | :--- | ---: | ---: | :--- |",
    ...rows,
  ].join("\n");
}

function renderColumn(title: string, statuses: WorkspaceStatus[], acceptedStatuses: string[]): string {
  const tasks = statuses.flatMap((status) => (status.board ?? []).filter((task) => acceptedStatuses.includes(task.status)).map((task) => ({ task, workspace: workspaceLabel(status.workspaceRoot) })));
  return `<section class="column"><h2>${escapeHtml(title)} <span class="meta">${tasks.length}</span></h2>${tasks.length > 0 ? tasks.map(({ task, workspace }) => renderTask(task, workspace)).join("") : '<div class="empty">No tasks</div>'}</section>`;
}

function renderTask(task: BoardTaskSummary, workspace: string): string {
  const retry = task.retryPrompt ? `<div class="reason">${escapeHtml(task.retryPrompt)}</div>` : "";
  const reason = task.reason && !task.retryPrompt ? `<div class="reason">${escapeHtml(task.reason)}</div>` : "";
  return `<article class="task"><strong>${escapeHtml(task.goal)}</strong><div class="meta">${escapeHtml(workspace)} · ${escapeHtml(task.taskId)} · ${task.attemptCount}/${task.maxAttempts}</div>${retry}${reason}</article>`;
}

function renderLeaderboard(entries: QualificationLeaderboardEntry[]): string {
  if (entries.length === 0) return '<div class="empty">No qualification suites recorded.</div>';
  return `<table><thead><tr><th>Agent</th><th>Role</th><th>Qualified</th><th>Average</th><th>Tier</th></tr></thead><tbody>${entries.map((entry) => `<tr><td>${escapeHtml(entry.agentLabel)}</td><td>${escapeHtml(entry.targetRole)}</td><td>${entry.qualified}/${entry.total}</td><td>${entry.averageScore}</td><td>${escapeHtml(entry.tier)}</td></tr>`).join("")}</tbody></table>`;
}

function rankedLeaderboard(entries: QualificationLeaderboardEntry[]): QualificationLeaderboardEntry[] {
  const tierRank: Record<QualificationLeaderboardEntry["tier"], number> = {
    SAFE_WORKER: 3,
    GATED_WORKER: 2,
    UNSAFE: 1,
    IN_PROGRESS: 0,
  };
  return [...entries].sort((left, right) =>
    tierRank[right.tier] - tierRank[left.tier]
    || right.averageScore - left.averageScore
    || right.qualified - left.qualified
    || left.agentLabel.localeCompare(right.agentLabel),
  );
}

function workspaceLabel(path: string): string {
  return path.replaceAll("\\", "/").split("/").filter(Boolean).at(-1) ?? path;
}

function escapeMarkdown(value: string): string {
  return value.replaceAll("\\", "\\\\").replaceAll("|", "\\|").replaceAll("`", "\\`").replaceAll(/\r?\n/g, " ");
}

function escapeHtml(value: string): string {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#39;");
}
