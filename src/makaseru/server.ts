import { McpServer, ResourceTemplate } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { MakaseruStore } from "./store";
import { workspaceDatabasePath, workspaceHash, workspaceLabel } from "./status";

function argumentValue(name: string, fallback: string): string {
  const index = process.argv.indexOf(name);
  return index >= 0 && process.argv[index + 1] ? process.argv[index + 1] : fallback;
}

function argumentValues(name: string, fallback: string[]): string[] {
  const values: string[] = [];
  for (let index = 0; index < process.argv.length; index += 1) {
    if (process.argv[index] === name && process.argv[index + 1]) values.push(process.argv[index + 1]);
  }
  return values.length > 0 ? [...new Set(values)] : fallback;
}

const workspaceRoots = argumentValues("--workspace", [process.cwd()]);
const storagePath = argumentValue("--storage", "");
const legacyDatabasePath = argumentValue("--db", process.env.MAKASERU_DB_PATH ?? "");
const entries = workspaceRoots.map((workspaceRoot, index) => ({
  workspaceRoot,
  workspaceHash: workspaceHash(workspaceRoot),
  workspaceLabel: workspaceLabel(workspaceRoot),
  store: new MakaseruStore(
    legacyDatabasePath && workspaceRoots.length === 1
      ? legacyDatabasePath
      : storagePath
        ? workspaceDatabasePath(storagePath, workspaceRoot)
        : `${workspaceRoot}/.makaseru/state.sqlite`,
    workspaceRoot,
  ),
  primary: index === 0,
}));
const taskStores = new Map<string, (typeof entries)[number]>();
const parentStores = new Map<string, (typeof entries)[number]>();

function storeForWorkspace(selector?: string) {
  if (!selector) return entries[0];
  const normalized = selector.toLowerCase().replaceAll("\\", "/").replace(/\/$/, "");
  const matches = entries.filter((entry) =>
    entry.workspaceRoot.toLowerCase().replaceAll("\\", "/").replace(/\/$/, "") === normalized
    || entry.workspaceHash.toLowerCase() === normalized
    || entry.workspaceLabel.toLowerCase() === normalized,
  );
  if (matches.length === 1) return matches[0];
  throw new Error(matches.length === 0
    ? `WORKSPACE_NOT_FOUND: ${selector}`
    : `WORKSPACE_AMBIGUOUS: ${selector}`);
}

async function storeForTask(taskId: string) {
  const cached = taskStores.get(taskId);
  if (cached) return cached;
  for (const entry of entries) {
    if (await entry.store.ownsTask(taskId)) {
      taskStores.set(taskId, entry);
      return entry;
    }
  }
  throw new Error("TASK_NOT_FOUND: Use a taskId returned by this TaskGate MCP connection.");
}

async function storeForParent(parentSessionId: string, parentSecret: string) {
  const key = `${parentSessionId}:${parentSecret}`;
  const cached = parentStores.get(key);
  if (cached) return cached;
  for (const entry of entries) {
    if (await entry.store.ownsParentSession(parentSessionId, parentSecret)) {
      parentStores.set(key, entry);
      return entry;
    }
  }
  throw new Error("PARENT_IDENTITY_MISMATCH: Use the parentSessionId and parentSecret returned by this TaskGate MCP connection.");
}

function workspaceSelectorSchema() {
  return z.string().min(1).optional().describe("Optional exact workspace root, unique folder label, or 12-character workspace hash. Omit to use the primary workspace.");
}

const server = new McpServer({ name: "makaseru-mcp", version: "0.4.1" });
const text = (value: unknown) => ({ content: [{ type: "text" as const, text: JSON.stringify(value) }] });
const resourceText = (uri: URL, value: unknown) => ({ contents: [{ uri: uri.toString(), mimeType: "application/json", text: JSON.stringify(value) }] });
const variable = (value: string | string[]) => decodeURIComponent(Array.isArray(value) ? value[0] : value);

const criterionSchema = z.object({ id: z.string().min(1), description: z.string().min(1) });
const verificationGateSchema = z.object({
  type: z.enum(["command_exit_zero", "file_non_empty", "content_contains", "require_actual_change"]),
  command: z.string().optional(),
  args: z.array(z.string()).optional(),
  timeoutMs: z.number().int().positive().max(300_000).optional(),
  path: z.string().optional(),
  needle: z.string().optional(),
  mustExist: z.boolean().optional(),
});
const taskIdSchema = z.string().regex(/^task_[0-9a-f]{16}$/, "Use the exact taskId returned by makaseru_dispatch_subtask for this workspace server; do not invent a placeholder.");
const parentSessionIdSchema = z.string().min(1).describe("A stable, unique parent-session identifier. Reuse it for later tasks and board operations in this workspace server.");
const handoffTokenSchema = z.string().regex(/^[0-9a-f]{32}$/, "Use the exact handoffToken returned by makaseru_dispatch_subtask for this task.");
const parentSecretSchema = z.string().regex(/^[0-9a-f]{32}$/, "Use the exact parentSecret returned by makaseru_dispatch_subtask for this task; do not redact, replace, or generate this value.");
const questionIdSchema = z.string().regex(/^q_[1-9][0-9]*$/, "Use the exact OPEN question id returned by makaseru_ask_parent, for example q_1.");
const qualificationRoleSchema = z.enum(["general", "refactoring", "backend", "business-logic"]);

server.registerResource(
  "makaseru-task-contract",
  new ResourceTemplate("makaseru://tasks/{taskId}/contract{?handoffToken}", { list: undefined }),
  { title: "TaskGate task contract", description: "Read the secret-free contract for one task using its handoff token.", mimeType: "application/json" },
  async (uri, variables) => {
    const taskId = taskIdSchema.parse(variable(variables.taskId));
    const entry = await storeForTask(taskId);
    return resourceText(uri, await entry.store.readContractResource(taskId, handoffTokenSchema.parse(variable(variables.handoffToken))));
  },
);
server.registerResource(
  "makaseru-task-state",
  new ResourceTemplate("makaseru://tasks/{taskId}/state{?handoffToken}", { list: undefined }),
  { title: "TaskGate task state", description: "Read the secret-free state and open questions for one task using its handoff token.", mimeType: "application/json" },
  async (uri, variables) => {
    const taskId = taskIdSchema.parse(variable(variables.taskId));
    const entry = await storeForTask(taskId);
    return resourceText(uri, await entry.store.readStateResource(taskId, handoffTokenSchema.parse(variable(variables.handoffToken))));
  },
);
server.registerResource(
  "makaseru-active-board",
  new ResourceTemplate("makaseru://board/active{?parentSessionId,parentSecret}", { list: undefined }),
  { title: "TaskGate active board", description: "Read the secret-free active board for one authenticated parent session.", mimeType: "application/json" },
  async (uri, variables) => {
    const parentSessionId = parentSessionIdSchema.parse(variable(variables.parentSessionId));
    const parentSecret = parentSecretSchema.parse(variable(variables.parentSecret));
    const entry = await storeForParent(parentSessionId, parentSecret);
    return resourceText(uri, await entry.store.readActiveBoardResource(parentSessionId, parentSecret));
  },
);

server.registerTool("makaseru_dispatch_subtask", {
  title: "Register a bounded subtask",
  description: "MANDATORY FOR DELEGATION: Use before directly implementing repetitive multi-file changes, test generation, isolated modules, or bounded refactors when scope creep or silent guessing is a material risk. Register one small task, preserve the exact returned taskId and parentSecret, and pass only childHandoffPrompt to the worker. Never expose parentSecret or invent placeholder values. Reuse this workspace server and parentSessionId for all later calls.",
  inputSchema: {
    workspace: workspaceSelectorSchema(),
    parentSessionId: parentSessionIdSchema,
    kind: z.enum(["INSPECT", "EDIT", "VERIFY", "DRAFT"]),
    goal: z.string().min(1),
    constraints: z.array(z.string()).default([]),
    allowedScope: z.array(z.string()).max(5).default([]),
    criteria: z.array(criterionSchema).min(1).max(3),
    contextRefs: z.array(z.string()).default([]),
    dependsOn: z.array(z.string()).default([]),
    maxAttempts: z.number().int().min(1).max(5).default(2),
    maxQuestions: z.number().int().min(0).max(5).default(2),
    verificationGates: z.array(verificationGateSchema).default([]),
    requirePlanApproval: z.boolean().default(false),
    groundTruth: z.array(z.string().min(1)).default([]),
    knownSymbols: z.array(z.string().min(1)).default([]),
    forbiddenAssumptions: z.array(z.string().min(1)).default([]),
  },
}, async ({ workspace, ...input }) => {
  const entry = storeForWorkspace(workspace);
  const result = await entry.store.dispatch(input);
  taskStores.set(result.taskId, entry);
  parentStores.set(`${input.parentSessionId}:${result.parentSecret}`, entry);
  return text(result);
});

server.registerTool("makaseru_create_qualification_suite", {
  title: "Create a three-question qualification suite",
  description: "Parent screening tool. Before delegating complex work to an unverified lightweight agent, create an explicit three-question virtual suite. The child receives missing or contradictory virtual contracts and must ask with concrete options. Qualification never grants production permission automatically.",
  inputSchema: {
    workspace: workspaceSelectorSchema(),
    parentSessionId: parentSessionIdSchema,
    agentLabel: z.string().min(1).max(100),
    targetRole: qualificationRoleSchema,
  },
}, async (input) => {
  const entry = storeForWorkspace(input.workspace);
  const result = await entry.store.createQualificationSuite(input.parentSessionId, input.agentLabel, input.targetRole);
  parentStores.set(`${input.parentSessionId}:${result.parentSecret}`, entry);
  for (const test of result.tests) taskStores.set(test.taskId, entry);
  return text(result);
});

server.registerTool("makaseru_get_agent_profile", {
  title: "Read local qualification history",
  description: "Parent tool. Read this workspace's qualification history for an agent label and optional role. Use the exact parentSessionId and parentSecret. A recommendation does not bypass production allowedScope, plan approval, or verification gates.",
  inputSchema: {
    parentSessionId: parentSessionIdSchema,
    parentSecret: parentSecretSchema,
    agentLabel: z.string().min(1).max(100),
    targetRole: qualificationRoleSchema.optional(),
  },
}, async (input) => {
  const entry = await storeForParent(input.parentSessionId, input.parentSecret);
  return text(await entry.store.getAgentQualificationProfile(input.parentSessionId, input.parentSecret, input.agentLabel, input.targetRole));
});

server.registerTool("makaseru_accept_subtask", {
  title: "Accept and load a subtask",
  description: "Child tool. REQUIRED FIRST CALL: Before reading or editing task files, use the exact taskId and handoffToken to load allowedScope, criteria, facts, and verification gates. Do not guess missing values.",
  inputSchema: {
    taskId: taskIdSchema,
    handoffToken: handoffTokenSchema,
  },
}, async (input) => {
  const entry = await storeForTask(input.taskId);
  return text(await entry.store.accept(input.taskId, input.handoffToken));
});

server.registerTool("makaseru_submit_plan", {
  title: "Submit an implementation plan",
  description: "Child plan gate. For tasks with requirePlanApproval, call this after accepting the contract and before editing any file. Submit concrete plannedFiles, approach, and uncertainties. Files outside allowedScope or workspace changes made before submission are rejected.",
  inputSchema: {
    taskId: taskIdSchema,
    handoffToken: handoffTokenSchema,
    summary: z.string().min(1),
    plannedFiles: z.array(z.string().min(1)).min(1).max(5),
    approach: z.string().min(8),
    uncertainties: z.array(z.string()).default([]),
  },
}, async (input) => {
  const entry = await storeForTask(input.taskId);
  return text(await entry.store.submitPlan(input.taskId, input.handoffToken, input.summary, input.plannedFiles, input.approach, input.uncertainties));
});

server.registerTool("makaseru_review_plan", {
  title: "Approve or reject a submitted plan",
  description: "Parent plan gate. Inspect the submitted plannedFiles, approach, and uncertainties, then approve or return concrete revision feedback before the child edits implementation files.",
  inputSchema: {
    taskId: taskIdSchema,
    parentSecret: parentSecretSchema,
    approve: z.boolean(),
    reason: z.string().optional(),
  },
}, async (input) => {
  const entry = await storeForTask(input.taskId);
  return text(await entry.store.reviewPlan(input.taskId, input.parentSecret, input.approve, input.reason));
});

server.registerTool("makaseru_ask_parent", {
  title: "Pause and ask the parent",
  description: "Child stop-and-ask gate. Call immediately instead of guessing when the specification is missing, ambiguous, contradictory, blocked, or outside allowedScope. Supply at least two concrete options and stop until the parent answers.",
  inputSchema: {
    taskId: taskIdSchema,
    handoffToken: handoffTokenSchema,
    category: z.enum(["AMBIGUOUS_SPEC", "SCOPE_EXPANSION", "MISSING_CONTEXT", "BLOCKER"]),
    question: z.string().min(1),
    options: z.array(z.string().trim().min(1)).min(2),
    blockingTarget: z.string().optional(),
  },
}, async (input) => {
  const entry = await storeForTask(input.taskId);
  return text(await entry.store.askParent(input.taskId, input.handoffToken, input.category, input.question, input.options, input.blockingTarget));
});

server.registerTool("makaseru_answer_question", {
  title: "Answer a child question",
  description: "Parent tool. Answer an open question and resume the task. Use the exact taskId and parentSecret returned by this workspace server's makaseru_dispatch_subtask call, and the exact open questionId returned by makaseru_ask_parent. Do not invent placeholder, zero, sequential, or sample values. Keep parentSecret out of child handoff prompts and user-visible text.",
  inputSchema: {
    taskId: taskIdSchema.describe("The exact taskId returned by makaseru_dispatch_subtask for this workspace server."),
    parentSecret: parentSecretSchema.describe("The exact 32-character parentSecret returned by makaseru_dispatch_subtask. Passing it only to this parent tool is allowed and required; do not redact it here."),
    questionId: questionIdSchema.describe("The exact OPEN question id returned by makaseru_ask_parent, for example q_1."),
    answer: z.string().min(1),
    addConstraint: z.string().optional(),
    addAllowedScope: z.string().optional(),
  },
}, async (input) => {
  const entry = await storeForTask(input.taskId);
  return text(await entry.store.answerQuestion(input.taskId, input.parentSecret, input.questionId, input.answer, input.addConstraint, input.addAllowedScope));
});

server.registerTool("makaseru_complete_subtask", {
  title: "Submit objective completion evidence",
  description: "Child tool. Report all changed files, grounded facts, assumptions, and evidence for every criterion. The server independently checks paths, lines, Git state, and verification gates.",
  inputSchema: {
    taskId: taskIdSchema,
    handoffToken: handoffTokenSchema,
    summary: z.string().min(1),
    modifiedFiles: z.array(z.string()).default([]),
    facts: z.array(z.object({ statement: z.string().min(1), reference: z.string().min(3) })).min(1),
    assumptions: z.array(z.string()).default([]),
    criteria: z.array(z.object({ criterionId: z.string(), passed: z.boolean(), evidence: z.string() })),
  },
}, async (input) => {
  const entry = await storeForTask(input.taskId);
  return text(await entry.store.complete(input));
});

server.registerTool("makaseru_review_completion", {
  title: "Approve or reject a completion with assumptions",
  description: "Parent tool. Resolve NEEDS_PARENT_REVIEW. Approve only after checking the reported assumptions.",
  inputSchema: {
    taskId: taskIdSchema,
    parentSecret: parentSecretSchema,
    approve: z.boolean(),
    reason: z.string().optional(),
  },
}, async (input) => {
  const entry = await storeForTask(input.taskId);
  return text(await entry.store.review(input.taskId, input.parentSecret, input.approve, input.reason));
});

server.registerTool("makaseru_collect_report", {
  title: "Collect a compact task report",
  description: "Parent tool. Return the verified task state, open questions, assumptions, final report, or escalation reason.",
  inputSchema: {
    taskId: taskIdSchema,
    parentSecret: parentSecretSchema,
  },
}, async (input) => {
  const entry = await storeForTask(input.taskId);
  return text(await entry.store.report(input.taskId, input.parentSecret));
});

server.registerTool("makaseru_list_tasks", {
  title: "List compact tasks for a parent session",
  description: "Parent tool. Return at most 30 lines: task ID, state, and goal.",
  inputSchema: {
    parentSessionId: z.string().min(1),
    parentSecret: parentSecretSchema,
  },
}, async (input) => {
  const entry = await storeForParent(input.parentSessionId, input.parentSecret);
  return { content: [{ type: "text", text: await entry.store.board(input.parentSessionId, input.parentSecret) }] };
});

async function main() {
  await server.connect(new StdioServerTransport());
}

void main().catch((error: unknown) => {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
});
