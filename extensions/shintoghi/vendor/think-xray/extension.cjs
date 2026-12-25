"use strict";
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// src/extension.ts
var extension_exports = {};
__export(extension_exports, {
  activate: () => activate,
  deactivate: () => deactivate
});
module.exports = __toCommonJS(extension_exports);
var import_node_path2 = __toESM(require("node:path"), 1);
var vscode = __toESM(require("vscode"), 1);

// ../xray-core/dist/diff.js
function shapeKey(anomaly2) {
  return JSON.stringify([...anomaly2.targetIds].sort());
}
function identityKey(anomaly2) {
  return JSON.stringify([anomaly2.unitIndex, anomaly2.code, shapeKey(anomaly2)]);
}
function intersectionOverUnion(left, right) {
  if (!left || !right) {
    return 0;
  }
  const x1 = Math.max(left.x, right.x);
  const y1 = Math.max(left.y, right.y);
  const x2 = Math.min(left.x + left.w, right.x + right.w);
  const y2 = Math.min(left.y + left.h, right.y + right.h);
  const intersection = Math.max(0, x2 - x1) * Math.max(0, y2 - y1);
  if (intersection === 0) {
    return 0;
  }
  const union = left.w * left.h + right.w * right.h - intersection;
  return union > 0 ? intersection / union : 0;
}
function spatialMatch(previous, current) {
  return previous.unitIndex === current.unitIndex && previous.code === current.code && intersectionOverUnion(previous.region, current.region) >= 0.25;
}
function diffScanResults(base, target) {
  const matchedBase = /* @__PURE__ */ new Set();
  const matchedTarget = /* @__PURE__ */ new Set();
  const persisted = [];
  for (const current of target.anomalies) {
    const match = base.anomalies.find((previous) => {
      if (matchedBase.has(previous.id)) {
        return false;
      }
      return identityKey(previous) === identityKey(current);
    });
    if (match) {
      matchedBase.add(match.id);
      matchedTarget.add(current.id);
      persisted.push(current);
    }
  }
  for (const current of target.anomalies) {
    if (matchedTarget.has(current.id)) {
      continue;
    }
    let bestMatch;
    let bestIoU = 0;
    for (const previous of base.anomalies) {
      if (matchedBase.has(previous.id) || !spatialMatch(previous, current)) {
        continue;
      }
      const score = intersectionOverUnion(previous.region, current.region);
      if (score > bestIoU) {
        bestIoU = score;
        bestMatch = previous;
      }
    }
    if (bestMatch) {
      matchedBase.add(bestMatch.id);
      matchedTarget.add(current.id);
      persisted.push(current);
    }
  }
  const resolved = base.anomalies.filter((anomaly2) => !matchedBase.has(anomaly2.id));
  const regressed = target.anomalies.filter((anomaly2) => !matchedTarget.has(anomaly2.id));
  const introducedErrors = regressed.filter((anomaly2) => anomaly2.severity === "error").length;
  const targetErrors = target.summary.errorCount;
  const rollbackRecommended = targetErrors > base.summary.errorCount || introducedErrors > 0;
  return {
    schemaVersion: "1.0.0",
    baseScanId: base.scanId,
    targetScanId: target.scanId,
    resolved,
    persisted,
    regressed,
    rollbackRecommended,
    reason: rollbackRecommended ? "Target scan introduced a rollback-triggering regression." : "No rollback-triggering regression was detected."
  };
}

// ../xray-core/dist/lifecycle.js
var DEFAULT_PATCH_LIFECYCLE_LIMITS = {
  maxAttempts: 1,
  maxPatches: 16,
  maxSourceBytes: 100 * 1024 * 1024,
  timeoutMs: 3e4,
  maxOutputExpansionRatio: 1.25
};

// src/scanner.ts
var import_node_crypto2 = require("node:crypto");

// src/rules.ts
function overlaps(leftStart, leftEnd, rightStart, rightEnd) {
  return Math.max(leftStart, rightStart) - 10 <= Math.min(leftEnd, rightEnd) + 10;
}
function anomaly(snapshot, code, severity2, message, targetIds, evidence, remediationHint, line = 1) {
  return {
    id: `${code}:${targetIds.join("|")}:${snapshot.totalEditSteps}:${snapshot.recentExecutions.length}`,
    code,
    severity: severity2,
    unitIndex: 0,
    targetIds,
    message,
    evidence,
    location: { line, column: 1 },
    remediationHint,
    review: { disposition: "ai_review", reason: "The finding describes a reasoning-process risk and requires agent re-evaluation." }
  };
}
function evaluateMetacognitiveRules(snapshot) {
  const anomalies = [];
  let looping = false;
  let drifting = false;
  let stuck = false;
  const recentEdits = snapshot.recentEdits.slice(-8);
  for (let index = 0; index <= recentEdits.length - 3; index += 1) {
    const first = recentEdits[index];
    const middle = recentEdits[index + 1];
    const last = recentEdits[index + 2];
    if (!first || !middle || !last) continue;
    if (first.filePath === middle.filePath && middle.filePath === last.filePath && overlaps(first.lineStart, first.lineEnd, middle.lineStart, middle.lineEnd) && overlaps(middle.lineStart, middle.lineEnd, last.lineStart, last.lineEnd) && first.contentHash === last.contentHash && first.contentHash !== middle.contentHash) {
      looping = true;
      anomalies.push(anomaly(
        snapshot,
        "THINK-001",
        "error",
        `Oscillation loop detected in ${last.filePath}: the same edit state was restored within recent saves.`,
        [last.filePath],
        { filePath: last.filePath, lineStart: last.lineStart, lineEnd: last.lineEnd, pattern: "A-B-A" },
        "Stop editing the oscillating block, record a checkpoint, and register a different hypothesis.",
        last.lineStart
      ));
      break;
    }
  }
  const failedTail = snapshot.recentExecutions.slice(-3);
  if (failedTail.length === 3 && failedTail.every((event) => event.exitCode !== 0) && failedTail[0]?.errorSignature === failedTail[1]?.errorSignature && failedTail[1]?.errorSignature === failedTail[2]?.errorSignature) {
    stuck = true;
    const latest = failedTail[2];
    anomalies.push(anomaly(
      snapshot,
      "THINK-002",
      "error",
      `Tunnel vision detected: the same execution error failed 3 consecutive times on "${latest?.command ?? "unknown command"}".`,
      [snapshot.databasePath],
      {
        errorSignature: latest?.errorSignature ?? "",
        command: latest?.command ?? "",
        failureCount: 3,
        activeHypothesisId: snapshot.activeHypothesis?.id ?? null
      },
      (snapshot.activeHypothesis?.fallbackPlan ? `Execute the registered fallback plan: ${snapshot.activeHypothesis.fallbackPlan}` : "Register a fundamentally different hypothesis before changing code again.") + " If the Decision Guard decision_review tool is available, call it for independent opinions before retrying."
    ));
  }
  const tailEdits = snapshot.recentEdits.slice(-3);
  if (snapshot.anchor && snapshot.anchor.allowedPaths.length > 0 && tailEdits.length === 3) {
    const allowedPaths = snapshot.anchor.allowedPaths.map((value) => value.replaceAll("\\", "/").replace(/^\.\//, "").replace(/\/$/, ""));
    const inAllowedPath = (filePath) => allowedPaths.some(
      (allowed) => allowed === "" || allowed === "." || filePath === allowed || filePath.startsWith(`${allowed}/`)
    );
    const outOfScope = tailEdits.filter((edit) => !inAllowedPath(edit.filePath));
    if (outOfScope.length === 3) {
      drifting = true;
      const latest = outOfScope[2];
      anomalies.push(anomaly(
        snapshot,
        "THINK-003",
        "warning",
        `Scope drift detected: the last 3 edits were outside [${snapshot.anchor.allowedPaths.join(", ")}].`,
        outOfScope.map((edit) => edit.filePath),
        { anchorId: snapshot.anchor.id, goal: snapshot.anchor.goal, allowedPaths: snapshot.anchor.allowedPaths },
        "Re-align with the anchored goal or explicitly update the anchor before continuing.",
        latest?.lineStart ?? 1
      ));
    }
  }
  const lastExecution = snapshot.recentExecutions.at(-1);
  const lastEdit = snapshot.recentEdits.at(-1);
  if (lastExecution?.exitCode !== void 0 && lastExecution.exitCode !== 0 && lastEdit && lastEdit.createdAt > lastExecution.createdAt && !lastEdit.hadPriorRead) {
    anomalies.push(anomaly(
      snapshot,
      "THINK-004",
      "warning",
      `Blind edit detected in ${lastEdit.filePath} after a failed command without a prior read.`,
      [lastEdit.filePath],
      { command: lastExecution.command, exitCode: lastExecution.exitCode, filePath: lastEdit.filePath },
      "Read the failing context and update the hypothesis before applying another patch.",
      lastEdit.lineStart
    ));
  }
  const checkpointStep = snapshot.lastCheckpoint?.stepCountAtCheckpoint ?? 0;
  const stepsSinceCheckpoint = snapshot.totalEditSteps - checkpointStep;
  if (stepsSinceCheckpoint >= 8) {
    drifting = true;
    anomalies.push(anomaly(
      snapshot,
      "THINK-005",
      "warning",
      `Context amnesia risk: ${stepsSinceCheckpoint} edit steps elapsed since the last checkpoint.`,
      [snapshot.databasePath],
      { totalEditSteps: snapshot.totalEditSteps, checkpointStep, stepsSinceCheckpoint },
      "Record a checkpoint with verified progress, rejected hypotheses, and remaining risks."
    ));
  }
  if (snapshot.anchor?.taskKind === "fix") {
    const premature = [...snapshot.recentEdits].reverse().find((edit) => edit.isNewFile && /(?:abstract|factory|interface|base|provider)/i.test(edit.filePath));
    if (premature) {
      drifting = true;
      anomalies.push(anomaly(
        snapshot,
        "THINK-006",
        "info",
        `Premature abstraction suspected: new file ${premature.filePath} was created during a fix task.`,
        [premature.filePath],
        { taskKind: snapshot.anchor.taskKind, filePath: premature.filePath, isNewFile: true },
        "Verify that a localized fix cannot satisfy the anchored goal before adding structure.",
        premature.lineStart
      ));
    }
  }
  return {
    anomalies,
    cognitiveStatus: looping ? "LOOPING" : stuck ? "STUCK" : drifting ? "DRIFTING" : "HEALTHY"
  };
}

// src/store.ts
var import_node_crypto = require("node:crypto");
var import_node_fs = require("node:fs");
var import_node_path = __toESM(require("node:path"), 1);
var import_node_sqlite = require("node:sqlite");
function text(row, key) {
  return String(row[key] ?? "");
}
function parseStringArray(row, key) {
  const parsed = JSON.parse(text(row, key) || "[]");
  return Array.isArray(parsed) ? parsed.map(String) : [];
}
function insideWorkspace(root, candidate) {
  const relative = import_node_path.default.relative(root, candidate);
  return relative === "" || relative !== ".." && !relative.startsWith(`..${import_node_path.default.sep}`) && !import_node_path.default.isAbsolute(relative);
}
function timestamp() {
  return (/* @__PURE__ */ new Date()).toISOString();
}
function redactSensitive(value) {
  return value.replace(/\b(Bearer\s+)[A-Za-z0-9._~+\-/=]+/gi, "$1<redacted>").replace(/((?:--?)(?:token|password|secret|api[-_]?key|pat|credential)(?:\s+|=))\S+/gi, "$1<redacted>").replace(/([?&](?:token|key|secret|api[-_]?key)=)[^&\s]+/gi, "$1<redacted>").replace(/([A-Za-z_]*(?:TOKEN|PASSWORD|SECRET|API_KEY|PAT)=)[^\s&]+/g, "$1<redacted>").replace(/(https?:\/\/)[^/@\s:]+:[^/@\s]+@/gi, "$1<redacted>:<redacted>@");
}
var ThinkSqliteStore = class {
  workspaceRoot;
  databasePath;
  database;
  constructor(workspaceRoot) {
    this.workspaceRoot = import_node_path.default.resolve(workspaceRoot);
    const databaseDirectory = import_node_path.default.join(this.workspaceRoot, ".xray");
    (0, import_node_fs.mkdirSync)(databaseDirectory, { recursive: true });
    this.databasePath = import_node_path.default.join(databaseDirectory, "think-xray.sqlite");
    this.database = new import_node_sqlite.DatabaseSync(this.databasePath);
    this.initialize();
  }
  initialize() {
    this.database.exec(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS anchors (
        id TEXT PRIMARY KEY,
        goal TEXT NOT NULL,
        task_kind TEXT NOT NULL,
        allowed_paths_json TEXT NOT NULL,
        invariants_json TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS hypotheses (
        id TEXT PRIMARY KEY,
        statement TEXT NOT NULL,
        verification_plan TEXT NOT NULL,
        fallback_plan TEXT NOT NULL,
        status TEXT NOT NULL,
        failure_count INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS edit_events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        file_path TEXT NOT NULL,
        line_start INTEGER NOT NULL,
        line_end INTEGER NOT NULL,
        content_hash TEXT NOT NULL,
        had_prior_read INTEGER NOT NULL,
        is_new_file INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS execution_events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        command TEXT NOT NULL,
        exit_code INTEGER NOT NULL,
        error_signature TEXT NOT NULL,
        summary TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS checkpoints (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        step_count INTEGER NOT NULL,
        progress_summary TEXT NOT NULL,
        rejected_json TEXT NOT NULL,
        risks_json TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS edit_events_created_at ON edit_events(created_at);
      CREATE INDEX IF NOT EXISTS execution_events_created_at ON execution_events(created_at);
    `);
  }
  nextEventTimestamp() {
    const row = this.database.prepare(`
      SELECT MAX(created_at) AS latest FROM (
        SELECT created_at FROM edit_events
        UNION ALL
        SELECT created_at FROM execution_events
      )
    `).get();
    const latest = row ? Date.parse(text(row, "latest")) : Number.NaN;
    return new Date(Math.max(Date.now(), Number.isFinite(latest) ? latest + 1 : 0)).toISOString();
  }
  pruneOldEvents() {
    this.database.exec(`
      DELETE FROM edit_events WHERE id NOT IN (SELECT id FROM edit_events ORDER BY id DESC LIMIT 5000);
      DELETE FROM execution_events WHERE id NOT IN (SELECT id FROM execution_events ORDER BY id DESC LIMIT 2000);
      DELETE FROM checkpoints WHERE id NOT IN (SELECT id FROM checkpoints ORDER BY id DESC LIMIT 200);
      DELETE FROM hypotheses WHERE status <> 'active' AND id NOT IN (SELECT id FROM hypotheses ORDER BY rowid DESC LIMIT 200);
      DELETE FROM anchors WHERE id NOT IN (SELECT id FROM anchors ORDER BY rowid DESC LIMIT 100);
    `);
  }
  setAnchor(input) {
    const now = timestamp();
    const anchor = {
      id: `anchor_${(0, import_node_crypto.randomUUID)()}`,
      goal: input.goal.trim(),
      taskKind: input.taskKind,
      allowedPaths: input.allowedPaths.map((value) => value.trim()).filter(Boolean),
      invariants: input.invariants.map((value) => value.trim()).filter(Boolean),
      createdAt: now
    };
    this.database.prepare(`
      INSERT INTO anchors (id, goal, task_kind, allowed_paths_json, invariants_json, created_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(anchor.id, anchor.goal, anchor.taskKind, JSON.stringify(anchor.allowedPaths), JSON.stringify(anchor.invariants), now);
    return anchor;
  }
  registerHypothesis(input) {
    const now = timestamp();
    this.database.prepare("UPDATE hypotheses SET status = 'rejected', updated_at = ? WHERE status = 'active'").run(now);
    const record = {
      id: `hypothesis_${(0, import_node_crypto.randomUUID)()}`,
      statement: input.statement.trim(),
      verificationPlan: input.verificationPlan.trim(),
      fallbackPlan: input.fallbackPlan.trim(),
      status: "active",
      failureCount: 0,
      createdAt: now,
      updatedAt: now
    };
    this.database.prepare(`
      INSERT INTO hypotheses (id, statement, verification_plan, fallback_plan, status, failure_count, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      record.id,
      record.statement,
      record.verificationPlan,
      record.fallbackPlan,
      record.status,
      0,
      record.createdAt,
      record.updatedAt
    );
    return record;
  }
  rejectActiveHypothesis() {
    return Number(this.database.prepare("UPDATE hypotheses SET status = 'rejected', updated_at = ? WHERE status = 'active'").run(timestamp()).changes);
  }
  recordEdit(input) {
    const resolved = import_node_path.default.resolve(this.workspaceRoot, input.filePath);
    if (!insideWorkspace(this.workspaceRoot, resolved)) {
      throw new Error("filePath must stay inside the workspace");
    }
    const filePath = import_node_path.default.relative(this.workspaceRoot, resolved).replaceAll("\\", "/") || ".";
    const contentHash = (0, import_node_crypto.createHash)("sha256").update(input.contentSnippet).digest("hex").slice(0, 20);
    const now = this.nextEventTimestamp();
    const result = this.database.prepare(`
      INSERT INTO edit_events (file_path, line_start, line_end, content_hash, had_prior_read, is_new_file, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(filePath, Math.max(1, input.lineStart), Math.max(input.lineStart, input.lineEnd), contentHash, input.hadPriorRead ? 1 : 0, input.isNewFile ? 1 : 0, now);
    this.pruneOldEvents();
    return {
      id: Number(result.lastInsertRowid),
      filePath,
      lineStart: Math.max(1, input.lineStart),
      lineEnd: Math.max(input.lineStart, input.lineEnd),
      contentHash,
      hadPriorRead: input.hadPriorRead,
      isNewFile: input.isNewFile === true,
      createdAt: now
    };
  }
  recordExecution(input) {
    const now = this.nextEventTimestamp();
    const command = redactSensitive(input.command);
    const normalized = redactSensitive(input.errorOutput).replaceAll(this.workspaceRoot, "<workspace>").replace(/:\d+:\d+/g, ":LINE:COL").replace(/[0-9a-f]{8,}/gi, "HEX").replaceAll("\\", "/").replace(/\s+/g, " ").trim().slice(0, 2e3);
    const errorSignature = input.exitCode === 0 ? "OK" : (0, import_node_crypto.createHash)("sha256").update(normalized || `exit-${input.exitCode}`).digest("hex").slice(0, 20);
    const summary = normalized.slice(0, 240);
    const result = this.database.prepare(`
      INSERT INTO execution_events (command, exit_code, error_signature, summary, created_at)
      VALUES (?, ?, ?, ?, ?)
    `).run(command, input.exitCode, errorSignature, summary, now);
    const active = this.database.prepare("SELECT * FROM hypotheses WHERE status = 'active' ORDER BY rowid DESC LIMIT 1").get();
    if (active && input.exitCode !== 0) {
      this.database.prepare("UPDATE hypotheses SET failure_count = failure_count + 1, updated_at = ? WHERE id = ?").run(now, text(active, "id"));
    } else if (active && redactSensitive(text(active, "verification_plan")) === command.trim()) {
      this.database.prepare("UPDATE hypotheses SET status = 'confirmed', updated_at = ? WHERE id = ?").run(now, text(active, "id"));
    }
    this.pruneOldEvents();
    return {
      id: Number(result.lastInsertRowid),
      command,
      exitCode: input.exitCode,
      errorSignature,
      summary,
      createdAt: now
    };
  }
  recordCheckpoint(input) {
    const total = this.database.prepare("SELECT COALESCE(MAX(id), 0) AS step FROM edit_events").get();
    const stepCountAtCheckpoint = Number(total.step ?? 0);
    const now = timestamp();
    const result = this.database.prepare(`
      INSERT INTO checkpoints (step_count, progress_summary, rejected_json, risks_json, created_at)
      VALUES (?, ?, ?, ?, ?)
    `).run(stepCountAtCheckpoint, input.progressSummary.trim(), JSON.stringify(input.rejectedHypotheses), JSON.stringify(input.remainingRisks), now);
    this.pruneOldEvents();
    return {
      id: Number(result.lastInsertRowid),
      stepCountAtCheckpoint,
      progressSummary: input.progressSummary.trim(),
      rejectedHypotheses: [...input.rejectedHypotheses],
      remainingRisks: [...input.remainingRisks],
      createdAt: now
    };
  }
  loadSnapshot() {
    const anchorRow = this.database.prepare("SELECT * FROM anchors ORDER BY rowid DESC LIMIT 1").get();
    const anchor = anchorRow ? {
      id: text(anchorRow, "id"),
      goal: text(anchorRow, "goal"),
      taskKind: text(anchorRow, "task_kind"),
      allowedPaths: parseStringArray(anchorRow, "allowed_paths_json"),
      invariants: parseStringArray(anchorRow, "invariants_json"),
      createdAt: text(anchorRow, "created_at")
    } : null;
    const hypothesisRows = this.database.prepare("SELECT * FROM hypotheses ORDER BY rowid DESC LIMIT 20").all();
    const hypotheses = hypothesisRows.map((row) => ({
      id: text(row, "id"),
      statement: text(row, "statement"),
      verificationPlan: text(row, "verification_plan"),
      fallbackPlan: text(row, "fallback_plan"),
      status: text(row, "status"),
      failureCount: Number(row.failure_count ?? 0),
      createdAt: text(row, "created_at"),
      updatedAt: text(row, "updated_at")
    }));
    const editRows = this.database.prepare("SELECT * FROM edit_events ORDER BY id DESC LIMIT 30").all();
    const recentEdits = editRows.reverse().map((row) => ({
      id: Number(row.id),
      filePath: text(row, "file_path"),
      lineStart: Number(row.line_start),
      lineEnd: Number(row.line_end),
      contentHash: text(row, "content_hash"),
      hadPriorRead: Number(row.had_prior_read) === 1,
      isNewFile: Number(row.is_new_file) === 1,
      createdAt: text(row, "created_at")
    }));
    const executionRows = this.database.prepare("SELECT * FROM execution_events ORDER BY id DESC LIMIT 20").all();
    const recentExecutions = executionRows.reverse().map((row) => ({
      id: Number(row.id),
      command: text(row, "command"),
      exitCode: Number(row.exit_code),
      errorSignature: text(row, "error_signature"),
      summary: text(row, "summary"),
      createdAt: text(row, "created_at")
    }));
    const checkpointRow = this.database.prepare("SELECT * FROM checkpoints ORDER BY id DESC LIMIT 1").get();
    const lastCheckpoint = checkpointRow ? {
      id: Number(checkpointRow.id),
      stepCountAtCheckpoint: Number(checkpointRow.step_count),
      progressSummary: text(checkpointRow, "progress_summary"),
      rejectedHypotheses: parseStringArray(checkpointRow, "rejected_json"),
      remainingRisks: parseStringArray(checkpointRow, "risks_json"),
      createdAt: text(checkpointRow, "created_at")
    } : null;
    const total = this.database.prepare("SELECT COALESCE(MAX(id), 0) AS step FROM edit_events").get();
    return {
      workspaceRoot: this.workspaceRoot,
      databasePath: this.databasePath,
      status: "HEALTHY",
      anchor,
      activeHypothesis: hypotheses.find((record) => record.status === "active") ?? null,
      hypotheses,
      recentEdits,
      recentExecutions,
      lastCheckpoint,
      totalEditSteps: Number(total.step ?? 0)
    };
  }
  close() {
    this.database.close();
  }
};

// src/scanner.ts
function scanThink(workspaceRoot) {
  const store = new ThinkSqliteStore(workspaceRoot);
  try {
    const snapshot = store.loadSnapshot();
    const evaluation = evaluateMetacognitiveRules(snapshot);
    snapshot.status = evaluation.cognitiveStatus;
    const targetHash = (0, import_node_crypto2.createHash)("sha256").update(JSON.stringify(snapshot)).digest("hex");
    const scannedAt = (/* @__PURE__ */ new Date()).toISOString();
    const errorCount = evaluation.anomalies.filter((item) => item.severity === "error").length;
    const warningCount = evaluation.anomalies.filter((item) => item.severity === "warning").length;
    const infoCount = evaluation.anomalies.filter((item) => item.severity === "info").length;
    const checkpointStep = snapshot.lastCheckpoint?.stepCountAtCheckpoint ?? 0;
    return {
      schemaVersion: "1.0.0",
      scanId: `think-${targetHash.slice(0, 16)}`,
      domain: "think",
      provider: "think-xray",
      targetPath: store.workspaceRoot,
      targetHash,
      scannedAt,
      summary: { targetCount: 1, errorCount, warningCount, infoCount },
      units: [
        {
          index: 0,
          name: "Reasoning Guard cognitive trace",
          hidden: false,
          sourcePath: store.databasePath,
          shapes: [],
          metrics: {
            cognitiveStatus: evaluation.cognitiveStatus,
            totalEditSteps: snapshot.totalEditSteps,
            stepsSinceCheckpoint: snapshot.totalEditSteps - checkpointStep
          }
        }
      ],
      anomalies: evaluation.anomalies,
      cognitiveStatus: evaluation.cognitiveStatus,
      stepsSinceCheckpoint: snapshot.totalEditSteps - checkpointStep,
      anchorGoal: snapshot.anchor?.goal ?? null,
      activeHypothesisId: snapshot.activeHypothesis?.id ?? null,
      snapshot
    };
  } finally {
    store.close();
  }
}

// src/heal.ts
function healThink(workspaceRoot) {
  const before = scanThink(workspaceRoot);
  const actions = [];
  const loopOrStuck = before.anomalies.some((item) => item.code === "THINK-001" || item.code === "THINK-002");
  const needsCheckpoint = before.anomalies.some((item) => item.code === "THINK-005");
  const canPivot = loopOrStuck && before.activeHypothesisId !== null;
  if (canPivot || needsCheckpoint) {
    const store = new ThinkSqliteStore(workspaceRoot);
    try {
      if (canPivot) {
        store.rejectActiveHypothesis();
        actions.push(`Rejected active hypothesis ${before.activeHypothesisId}.`);
      }
      store.recordCheckpoint({
        progressSummary: canPivot || needsCheckpoint ? `Reasoning Guard recovery checkpoint inserted after ${before.anomalies.map((item) => item.code).join(", ")}.` : "Reasoning Guard manual checkpoint.",
        rejectedHypotheses: before.snapshot.hypotheses.filter((item) => item.status === "rejected" || item.failureCount >= 3 || item.id === before.activeHypothesisId).map((item) => `${item.id}: ${item.statement}`),
        remainingRisks: before.anomalies.map((item) => item.message)
      });
      actions.push("Inserted a metacognitive recovery checkpoint.");
    } finally {
      store.close();
    }
  }
  const after = scanThink(workspaceRoot);
  return {
    applied: actions.length,
    actions,
    before,
    after,
    diff: diffScanResults(before, after)
  };
}

// src/tools.ts
var taskKinds = /* @__PURE__ */ new Set(["fix", "feature", "refactor", "docs", "chore"]);
function requiredString(value, name) {
  if (typeof value !== "string" || !value.trim()) throw new Error(`${name} must be a non-empty string`);
  return value.trim();
}
function stringArray(value) {
  return Array.isArray(value) ? value.map(String).map((item) => item.trim()).filter(Boolean) : [];
}
function anchorWorkspace(root, input) {
  const taskKind = requiredString(input.taskKind, "taskKind");
  if (!taskKinds.has(taskKind)) throw new Error("taskKind is invalid");
  const store = new ThinkSqliteStore(root);
  try {
    return {
      ok: true,
      anchor: store.setAnchor({
        goal: requiredString(input.goal, "goal"),
        taskKind,
        allowedPaths: stringArray(input.allowedPaths),
        invariants: stringArray(input.invariants)
      })
    };
  } finally {
    store.close();
  }
}
function registerHypothesis(root, input) {
  const store = new ThinkSqliteStore(root);
  try {
    return {
      ok: true,
      hypothesis: store.registerHypothesis({
        statement: requiredString(input.statement, "statement"),
        verificationPlan: requiredString(input.verificationPlan, "verificationPlan"),
        fallbackPlan: requiredString(input.fallbackPlan, "fallbackPlan")
      })
    };
  } finally {
    store.close();
  }
}
function recordEvent(root, input) {
  const eventType = requiredString(input.eventType, "eventType");
  const store = new ThinkSqliteStore(root);
  try {
    if (eventType === "edit") {
      store.recordEdit({
        filePath: requiredString(input.filePath, "filePath"),
        lineStart: typeof input.lineStart === "number" ? input.lineStart : 1,
        lineEnd: typeof input.lineEnd === "number" ? input.lineEnd : 1,
        contentSnippet: typeof input.contentSnippet === "string" ? input.contentSnippet : "",
        hadPriorRead: input.hadPriorRead === true,
        isNewFile: input.isNewFile === true
      });
    } else if (eventType === "execution") {
      store.recordExecution({
        command: requiredString(input.command, "command"),
        exitCode: typeof input.exitCode === "number" ? input.exitCode : 1,
        errorOutput: typeof input.errorOutput === "string" ? input.errorOutput : ""
      });
    } else {
      throw new Error("eventType must be edit or execution");
    }
  } finally {
    store.close();
  }
  return scanThink(root);
}
function recordCheckpoint(root, input) {
  const store = new ThinkSqliteStore(root);
  try {
    return {
      ok: true,
      checkpoint: store.recordCheckpoint({
        progressSummary: requiredString(input.progressSummary, "progressSummary"),
        rejectedHypotheses: stringArray(input.rejectedHypotheses),
        remainingRisks: stringArray(input.remainingRisks)
      })
    };
  } finally {
    store.close();
  }
}

// src/extension.ts
var scans = /* @__PURE__ */ new Map();
function workspaceFolder(uri) {
  return uri ? vscode.workspace.getWorkspaceFolder(uri) : vscode.workspace.workspaceFolders?.[0];
}
function enabled(uri) {
  return vscode.workspace.getConfiguration("agentGuardians.reasoning", uri).get("enabled", true);
}
function severity(value) {
  if (value === "error") return vscode.DiagnosticSeverity.Error;
  if (value === "warning") return vscode.DiagnosticSeverity.Warning;
  return vscode.DiagnosticSeverity.Information;
}
function anomalyPath(root, target) {
  return import_node_path2.default.isAbsolute(target) ? target : import_node_path2.default.resolve(root, target);
}
function updateStatus(status, result) {
  if (!result || process.env.AGENT_GUARDIANS_UNIFIED_STATUS) {
    status.hide();
    return;
  }
  const icon = {
    HEALTHY: "pulse",
    DRIFTING: "compass",
    LOOPING: "sync~spin",
    STUCK: "warning"
  };
  const count = result.anomalies.length;
  status.text = `$(${icon[result.cognitiveStatus]})${count ? ` ${count}` : ""}`;
  status.tooltip = `Reasoning Guard: ${result.cognitiveStatus}; ${count} metacognitive diagnostic${count === 1 ? "" : "s"}`;
  status.backgroundColor = result.cognitiveStatus === "LOOPING" || result.cognitiveStatus === "STUCK" ? new vscode.ThemeColor("statusBarItem.errorBackground") : result.cognitiveStatus === "DRIFTING" ? new vscode.ThemeColor("statusBarItem.warningBackground") : void 0;
  status.show();
}
function diagnosticUris(root, result) {
  const uris = /* @__PURE__ */ new Set();
  for (const anomaly2 of result.anomalies) {
    const targets = anomaly2.targetIds.length > 0 ? anomaly2.targetIds : [result.snapshot.databasePath];
    for (const target of targets) uris.add(vscode.Uri.file(anomalyPath(root, target)).toString());
  }
  return uris;
}
function clearDiagnostics(root, result, collection) {
  if (!result) return;
  for (const uri of diagnosticUris(root, result)) collection.delete(vscode.Uri.parse(uri));
}
function updateDiagnostics(root, result, collection) {
  const grouped = /* @__PURE__ */ new Map();
  for (const anomaly2 of result.anomalies) {
    const targets = anomaly2.targetIds.length > 0 ? anomaly2.targetIds : [result.snapshot.databasePath];
    for (const target of targets) {
      const targetPath = anomalyPath(root, target);
      const line = Math.max(0, (anomaly2.location?.line ?? 1) - 1);
      const diagnostic = new vscode.Diagnostic(
        new vscode.Range(line, 0, line, Math.max(1, anomaly2.location?.endColumn ?? 120)),
        `[${anomaly2.code}] ${anomaly2.message}
${anomaly2.remediationHint ?? ""}`,
        severity(anomaly2.severity)
      );
      diagnostic.source = "Reasoning Guard";
      diagnostic.code = anomaly2.code;
      const key = vscode.Uri.file(targetPath).toString();
      grouped.set(key, [...grouped.get(key) ?? [], diagnostic]);
    }
  }
  for (const [uri, diagnostics] of grouped) collection.set(vscode.Uri.parse(uri), diagnostics);
}
function languageModelResult(value) {
  return new vscode.LanguageModelToolResult([new vscode.LanguageModelTextPart(JSON.stringify(value, null, 2))]);
}
function relativeFile(root, filePath) {
  const relative = import_node_path2.default.relative(root, filePath).replaceAll("\\", "/");
  if (!relative || relative === ".." || relative.startsWith("../") || import_node_path2.default.isAbsolute(relative)) return void 0;
  if (relative.startsWith(".xray/") || relative.startsWith(".git/")) return void 0;
  return relative;
}
function activate(context) {
  const collection = vscode.languages.createDiagnosticCollection("think-xray");
  const status = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 94);
  status.command = "agentGuardians.reasoning.scan";
  const readFiles = /* @__PURE__ */ new Set();
  const createdFiles = /* @__PURE__ */ new Set();
  const changedRanges = /* @__PURE__ */ new Map();
  let watcherTimer;
  const refresh = async (root2, silent = true) => {
    const folder = vscode.workspace.workspaceFolders?.find((item) => item.uri.fsPath === root2);
    const previous = scans.get(root2);
    clearDiagnostics(root2, previous, collection);
    if (!folder || !enabled(folder.uri)) {
      scans.delete(root2);
      updateStatus(status);
      return void 0;
    }
    const result = scanThink(root2);
    scans.set(root2, result);
    updateDiagnostics(root2, result, collection);
    updateStatus(status, result);
    if (!silent) {
      void vscode.window.showInformationMessage(`Reasoning Guard: ${result.cognitiveStatus}, ${result.anomalies.length} diagnostic(s).`);
    }
    return result;
  };
  const refreshAll = async (silent = true) => {
    for (const folder of vscode.workspace.workspaceFolders ?? []) await refresh(folder.uri.fsPath, silent);
  };
  const markRead = (uri) => {
    if (uri.scheme === "file") readFiles.add(uri.fsPath);
  };
  context.subscriptions.push(collection, status, {
    dispose: () => {
      if (watcherTimer) clearTimeout(watcherTimer);
      readFiles.clear();
      createdFiles.clear();
      changedRanges.clear();
    }
  });
  context.subscriptions.push(
    vscode.workspace.onDidOpenTextDocument((document) => markRead(document.uri)),
    vscode.window.onDidChangeActiveTextEditor((editor) => {
      if (editor) markRead(editor.document.uri);
    }),
    vscode.window.onDidChangeTextEditorSelection((event) => markRead(event.textEditor.document.uri)),
    vscode.workspace.onDidCreateFiles((event) => {
      for (const uri of event.files) createdFiles.add(uri.fsPath);
    }),
    vscode.workspace.onDidChangeTextDocument((event) => {
      if (event.document.uri.scheme !== "file" || event.contentChanges.length === 0) return;
      let lineStart = Number.MAX_SAFE_INTEGER;
      let lineEnd = 1;
      for (const change of event.contentChanges) {
        lineStart = Math.min(lineStart, change.range.start.line + 1);
        lineEnd = Math.max(lineEnd, change.range.end.line + 1 + change.text.split("\n").length - 1);
      }
      changedRanges.set(event.document.uri.fsPath, { lineStart, lineEnd: Math.max(lineStart, lineEnd) });
    }),
    vscode.workspace.onDidSaveTextDocument(async (document) => {
      if (document.uri.scheme !== "file" || !enabled(document.uri) || !vscode.workspace.getConfiguration("agentGuardians.reasoning", document.uri).get("autoCapture", true)) return;
      const folder = workspaceFolder(document.uri);
      if (!folder) return;
      const relative = relativeFile(folder.uri.fsPath, document.uri.fsPath);
      if (!relative) return;
      const range = changedRanges.get(document.uri.fsPath) ?? { lineStart: 1, lineEnd: Math.min(document.lineCount, 20) };
      const startLine = Math.max(0, range.lineStart - 1);
      const endLine = Math.min(document.lineCount - 1, Math.max(startLine, range.lineEnd - 1));
      const snippet = document.getText(new vscode.Range(startLine, 0, endLine, document.lineAt(endLine).text.length));
      const store = new ThinkSqliteStore(folder.uri.fsPath);
      try {
        store.recordEdit({
          filePath: relative,
          lineStart: range.lineStart,
          lineEnd: range.lineEnd,
          contentSnippet: snippet,
          hadPriorRead: readFiles.has(document.uri.fsPath),
          isNewFile: createdFiles.has(document.uri.fsPath)
        });
      } finally {
        store.close();
      }
      readFiles.delete(document.uri.fsPath);
      createdFiles.delete(document.uri.fsPath);
      changedRanges.delete(document.uri.fsPath);
      await refresh(folder.uri.fsPath);
    })
  );
  if (typeof vscode.window.onDidEndTerminalShellExecution === "function") {
    context.subscriptions.push(vscode.window.onDidEndTerminalShellExecution(async (event) => {
      const commandLine = event.execution.commandLine.value.trim();
      if (!commandLine || /^(?:cd|ls|dir|pwd|clear|cls|echo)\b/i.test(commandLine)) return;
      const folder = workspaceFolder();
      if (!folder || !enabled(folder.uri) || !vscode.workspace.getConfiguration("agentGuardians.reasoning", folder.uri).get("autoCapture", true)) return;
      let errorOutput = "";
      if ((event.exitCode ?? 0) !== 0) {
        try {
          const stream = event.execution.read();
          for await (const chunk of stream) {
            errorOutput += chunk;
            if (errorOutput.length >= 4e3) break;
          }
        } catch {
          errorOutput = `Command exited with code ${event.exitCode ?? "unknown"}`;
        }
      }
      const store = new ThinkSqliteStore(folder.uri.fsPath);
      try {
        store.recordExecution({ command: commandLine, exitCode: event.exitCode ?? 0, errorOutput });
      } finally {
        store.close();
      }
      await refresh(folder.uri.fsPath);
    }));
  }
  const dbWatcher = vscode.workspace.createFileSystemWatcher("**/.xray/think-xray.sqlite*");
  const scheduleRefresh = () => {
    if (watcherTimer) clearTimeout(watcherTimer);
    watcherTimer = setTimeout(() => {
      void refreshAll();
    }, 200);
  };
  dbWatcher.onDidChange(scheduleRefresh);
  dbWatcher.onDidCreate(scheduleRefresh);
  context.subscriptions.push(dbWatcher);
  const provider = {
    provideMcpServerDefinitions: () => {
      const root2 = workspaceFolder()?.uri.fsPath ?? "";
      return [new vscode.McpStdioServerDefinition(
        "Reasoning Guard",
        process.execPath,
        [context.asAbsolutePath(import_node_path2.default.join("dist", "mcp.cjs"))],
        { ELECTRON_RUN_AS_NODE: "1", THINK_XRAY_WORKSPACE_ROOT: root2 },
        String(context.extension.packageJSON.version)
      )];
    }
  };
  context.subscriptions.push(vscode.lm.registerMcpServerDefinitionProvider("agent-guardians.reasoning", provider));
  const root = () => workspaceFolder()?.uri.fsPath ?? "";
  if (!process.env.AGENT_GUARDIANS_UNIFIED_STATUS) context.subscriptions.push(
    vscode.lm.registerTool("reasoning_anchor", { invoke: (invocation) => languageModelResult(anchorWorkspace(root(), invocation.input)) }),
    vscode.lm.registerTool("reasoning_hypothesize", { invoke: (invocation) => languageModelResult(registerHypothesis(root(), invocation.input)) }),
    vscode.lm.registerTool("reasoning_record_event", { invoke: async (invocation) => {
      const result = recordEvent(root(), invocation.input);
      await refresh(root());
      return languageModelResult(result);
    } }),
    vscode.lm.registerTool("reasoning_scan", { invoke: async () => {
      const result = await refresh(root(), true);
      return languageModelResult(result ?? { error: "Open a trusted workspace before scanning." });
    } }),
    vscode.lm.registerTool("reasoning_checkpoint", { invoke: (invocation) => languageModelResult(recordCheckpoint(root(), invocation.input)) })
  );
  context.subscriptions.push(
    vscode.commands.registerCommand("agentGuardians.reasoning.scan", async () => {
      await refreshAll(false);
    }),
    vscode.commands.registerCommand("agentGuardians.reasoning.checkpoint", async () => {
      const currentRoot = root();
      if (!currentRoot) return;
      const result = healThink(currentRoot);
      await refresh(currentRoot);
      void vscode.window.showInformationMessage(`Reasoning Guard: ${result.actions.length ? result.actions.join(" ") : "No recovery action was needed."}`);
    }),
    vscode.commands.registerCommand("agentGuardians.reasoning.copyAiReport", async () => {
      const result = scans.get(root()) ?? (root() ? scanThink(root()) : void 0);
      if (!result) {
        void vscode.window.showInformationMessage("Reasoning Guard: open a trusted workspace before copying a report.");
        return;
      }
      await vscode.env.clipboard.writeText(JSON.stringify(result, null, 2));
    }),
    vscode.commands.registerCommand("agentGuardians.reasoning.copyMcpConfig", async () => {
      const server = context.asAbsolutePath(import_node_path2.default.join("dist", "mcp.cjs"));
      await vscode.env.clipboard.writeText(JSON.stringify({ servers: { "think-xray": { type: "stdio", command: process.execPath, args: [server] } } }, null, 2));
    }),
    vscode.workspace.onDidChangeConfiguration((event) => {
      if (event.affectsConfiguration("agentGuardians.reasoning")) void refreshAll();
    })
  );
  void refreshAll();
}
function deactivate() {
  scans.clear();
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  activate,
  deactivate
});
