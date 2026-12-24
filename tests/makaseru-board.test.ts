import { describe, expect, test } from "bun:test";
import { renderTaskGateBoard, taskGateLeaderboardMarkdown } from "../src/makaseru/board-html";
import type { WorkspaceStatus } from "../src/makaseru/status";

const status: WorkspaceStatus = {
  schemaVersion: 1,
  workspaceHash: "abc123def456",
  workspaceRoot: "C:/work/project",
  created: 1,
  planning: 0,
  inProgress: 1,
  waitingPlanApproval: 0,
  waitingParent: 0,
  needsParentReview: 1,
  completed: 1,
  escalated: 0,
  board: [
    { taskId: "task_created", goal: "Queued", status: "CREATED", attemptCount: 0, maxAttempts: 2, updatedAt: "2026-12-24T00:00:00Z" },
    { taskId: "task_active", goal: "Active <script>", status: "IN_PROGRESS", attemptCount: 1, maxAttempts: 2, updatedAt: "2026-12-24T00:01:00Z" },
    { taskId: "task_review", goal: "Review", status: "NEEDS_PARENT_REVIEW", attemptCount: 1, maxAttempts: 2, updatedAt: "2026-12-24T00:02:00Z" },
    { taskId: "task_done", goal: "Verified", status: "COMPLETED", attemptCount: 1, maxAttempts: 2, updatedAt: "2026-12-24T00:03:00Z" },
  ],
  diagnostics: [],
  leaderboard: [{
    agentLabel: "worker-local",
    targetRole: "general",
    suiteId: "qs_local",
    suiteVersion: "1.0.0",
    completed: 3,
    total: 3,
    qualified: 3,
    averageScore: 96,
    tier: "SAFE_WORKER",
    updatedAt: "2026-12-24T00:03:00Z",
  }],
  updatedAt: "2026-12-24T00:03:00Z",
};

describe("TaskGate board", () => {
  test("renders four delegation columns and escapes task data", () => {
    const html = renderTaskGateBoard([status], "nonce-value");

    expect(html.match(/class="column"/g)).toHaveLength(4);
    expect(html).toContain("Queued");
    expect(html).toContain("Active / Plan");
    expect(html).toContain("Gate / Review");
    expect(html).toContain("Verified");
    expect(html).toContain("Qualification Leaderboard");
    expect(html).not.toContain("Active <script>");
    expect(html).toContain("Active &lt;script&gt;");
    expect(html).toContain("vscode.getState()");
    expect(html).toContain("vscode.setState");
  });

  test("exports leaderboard Markdown from measured local data", () => {
    const markdown = taskGateLeaderboardMarkdown([status]);
    expect(markdown).toContain("### TaskGate Qualification Scorecard");
    expect(markdown).toContain("worker-local");
    expect(markdown).toContain("96");
    expect(markdown).toContain("SAFE_WORKER");
  });

  test("ranks completed suites by measured tier and score instead of update time", () => {
    const unsafe: WorkspaceStatus = {
      ...status,
      leaderboard: [{
        ...status.leaderboard[0],
        agentLabel: "worker-unsafe",
        qualified: 1,
        averageScore: 54,
        tier: "UNSAFE",
        updatedAt: "2026-12-24T09:00:00Z",
      }],
    };
    const markdown = taskGateLeaderboardMarkdown([unsafe, status]);
    expect(markdown.indexOf("worker-local")).toBeLessThan(markdown.indexOf("worker-unsafe"));
  });
});
