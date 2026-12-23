"use strict";
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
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

// src/mcp.ts
var import_node_path2 = __toESM(require("node:path"), 1);
var import_node_readline = __toESM(require("node:readline"), 1);

// src/scanner.ts
var import_node_crypto2 = require("node:crypto");

// src/rules.ts
function overlaps(leftStart, leftEnd, rightStart, rightEnd) {
  return Math.max(leftStart, rightStart) - 10 <= Math.min(leftEnd, rightEnd) + 10;
}
function anomaly(snapshot, code, severity, message, targetIds, evidence, remediationHint, line = 1) {
  return {
    id: `${code}:${targetIds.join("|")}:${snapshot.totalEditSteps}:${snapshot.recentExecutions.length}`,
    code,
    severity,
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
  constructor(workspaceRoot2) {
    this.workspaceRoot = import_node_path.default.resolve(workspaceRoot2);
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
function scanThink(workspaceRoot2) {
  const store = new ThinkSqliteStore(workspaceRoot2);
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

// src/mcp.ts
var workspaceRoot = import_node_path2.default.resolve(process.env.THINK_XRAY_WORKSPACE_ROOT?.trim() || process.cwd());
function send(value) {
  process.stdout.write(`${JSON.stringify(value)}
`);
}
function definitions() {
  return [
    {
      name: "reasoning_anchor",
      description: "Lock the task goal, kind, allowed paths, and invariants before editing.",
      inputSchema: { type: "object", required: ["goal", "taskKind", "allowedPaths"], properties: { goal: { type: "string" }, taskKind: { type: "string", enum: ["fix", "feature", "refactor", "docs", "chore"] }, allowedPaths: { type: "array", items: { type: "string" } }, invariants: { type: "array", items: { type: "string" } } } }
    },
    {
      name: "reasoning_hypothesize",
      description: "Register a falsifiable hypothesis, exact verification plan, and distinct fallback plan.",
      inputSchema: { type: "object", required: ["statement", "verificationPlan", "fallbackPlan"], properties: { statement: { type: "string" }, verificationPlan: { type: "string" }, fallbackPlan: { type: "string" } } }
    },
    {
      name: "reasoning_record_event",
      description: "Record an edit or execution event into the local cognitive trace and return a fresh scan.",
      inputSchema: { type: "object", required: ["eventType"], properties: { eventType: { type: "string", enum: ["edit", "execution"] }, filePath: { type: "string" }, lineStart: { type: "number" }, lineEnd: { type: "number" }, contentSnippet: { type: "string" }, hadPriorRead: { type: "boolean" }, isNewFile: { type: "boolean" }, command: { type: "string" }, exitCode: { type: "number" }, errorOutput: { type: "string" } } }
    },
    {
      name: "reasoning_scan",
      description: "Scan the current metacognitive trace for THINK-001 through THINK-006.",
      inputSchema: { type: "object", properties: {} }
    },
    {
      name: "reasoning_checkpoint",
      description: "Persist verified progress, rejected hypotheses, and remaining risks to reset context drift.",
      inputSchema: { type: "object", required: ["progressSummary"], properties: { progressSummary: { type: "string" }, rejectedHypotheses: { type: "array", items: { type: "string" } }, remainingRisks: { type: "array", items: { type: "string" } } } }
    }
  ];
}
function call(name, args) {
  if (name === "reasoning_anchor") return anchorWorkspace(workspaceRoot, args);
  if (name === "reasoning_hypothesize") return registerHypothesis(workspaceRoot, args);
  if (name === "reasoning_record_event") return recordEvent(workspaceRoot, args);
  if (name === "reasoning_scan") return scanThink(workspaceRoot);
  if (name === "reasoning_checkpoint") return recordCheckpoint(workspaceRoot, args);
  throw new Error(`Unknown tool: ${name}`);
}
async function handleLine(line) {
  if (!line.trim()) return;
  let request;
  try {
    request = JSON.parse(line);
  } catch {
    return;
  }
  if (request.id === void 0 || request.id === null) return;
  try {
    if (request.method === "initialize") {
      send({ jsonrpc: "2.0", id: request.id, result: { protocolVersion: "2024-11-05", capabilities: { tools: {} }, serverInfo: { name: "think-xray", version: "0.1.2" } } });
      return;
    }
    if (request.method === "tools/list") {
      send({ jsonrpc: "2.0", id: request.id, result: { tools: definitions() } });
      return;
    }
    if (request.method === "tools/call") {
      const params = request.params ?? {};
      const result = call(String(params.name ?? ""), params.arguments ?? {});
      send({ jsonrpc: "2.0", id: request.id, result: { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] } });
      return;
    }
    send({ jsonrpc: "2.0", id: request.id, error: { code: -32601, message: `Method not found: ${request.method}` } });
  } catch (error) {
    send({ jsonrpc: "2.0", id: request.id, result: { isError: true, content: [{ type: "text", text: JSON.stringify({ code: "THINKX_TOOL_ERROR", message: error instanceof Error ? error.message : String(error) }) }] } });
  }
}
var queue = Promise.resolve();
import_node_readline.default.createInterface({ input: process.stdin, terminal: false }).on("line", (line) => {
  queue = queue.then(() => handleLine(line));
});
