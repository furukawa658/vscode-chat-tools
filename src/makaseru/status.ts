import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";

export const SCHEMA_VERSION = 1;

export interface BoardTaskSummary {
  taskId: string;
  goal: string;
  status: string;
  attemptCount: number;
  maxAttempts: number;
  updatedAt: string;
  reason?: string;
  retryPrompt?: string;
}

export interface WorkspaceDiagnostic {
  taskId: string;
  path: string;
  line: number;
  code: string;
  message: string;
}

export interface QualificationLeaderboardEntry {
  agentLabel: string;
  targetRole: string;
  suiteId: string;
  suiteVersion: string;
  completed: number;
  total: number;
  qualified: number;
  averageScore: number;
  tier: "IN_PROGRESS" | "SAFE_WORKER" | "GATED_WORKER" | "UNSAFE";
  updatedAt: string;
}

export interface WorkspaceStatus {
  schemaVersion: number;
  workspaceHash: string;
  workspaceRoot: string;
  created: number;
  planning: number;
  inProgress: number;
  waitingPlanApproval: number;
  waitingParent: number;
  needsParentReview: number;
  completed: number;
  escalated: number;
  board: BoardTaskSummary[];
  diagnostics: WorkspaceDiagnostic[];
  leaderboard: QualificationLeaderboardEntry[];
  updatedAt: string;
}

export function workspaceHash(workspaceRoot: string): string {
  return createHash("sha256").update(resolve(workspaceRoot)).digest("hex").slice(0, 12);
}

export function workspaceLabel(workspaceRoot: string): string {
  return basename(resolve(workspaceRoot)) || resolve(workspaceRoot);
}

export function workspaceDatabasePath(storagePath: string, workspaceRoot: string): string {
  return join(storagePath, "workspaces", workspaceHash(workspaceRoot), "state.sqlite");
}

export function statusPath(databasePath: string): string {
  return `${databasePath}.status.json`;
}

export function readWorkspaceStatus(databasePath: string, workspaceRoot: string): WorkspaceStatus {
  const path = statusPath(databasePath);
  const defaults: WorkspaceStatus = {
    schemaVersion: SCHEMA_VERSION,
    workspaceHash: workspaceHash(workspaceRoot),
    workspaceRoot: resolve(workspaceRoot),
    created: 0,
    planning: 0,
    inProgress: 0,
    waitingPlanApproval: 0,
    waitingParent: 0,
    needsParentReview: 0,
    completed: 0,
    escalated: 0,
    board: [],
    diagnostics: [],
    leaderboard: [],
    updatedAt: "",
  };
  try {
    const status = JSON.parse(readFileSync(path, "utf8")) as Partial<WorkspaceStatus>;
    if (status.workspaceHash === defaults.workspaceHash) return { ...defaults, ...status };
  } catch {}
  return defaults;
}

export function statusText(statuses: WorkspaceStatus[]): string {
  const counts = statuses.reduce((total, status) => ({
    waitingPlanApproval: total.waitingPlanApproval + (status.waitingPlanApproval ?? 0),
    waitingParent: total.waitingParent + status.waitingParent,
    needsParentReview: total.needsParentReview + status.needsParentReview,
    escalated: total.escalated + status.escalated,
  }), { waitingPlanApproval: 0, waitingParent: 0, needsParentReview: 0, escalated: 0 });
  return `$(git-compare) P:${counts.waitingPlanApproval} Q:${counts.waitingParent} R:${counts.needsParentReview} E:${counts.escalated}`;
}
