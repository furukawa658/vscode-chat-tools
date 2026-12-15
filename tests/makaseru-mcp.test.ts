import { afterEach, describe, expect, test } from "bun:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { workspaceHash } from "../src/makaseru/status";

const dirs: string[] = [];

function parseText<T>(result: Awaited<ReturnType<Client["callTool"]>>): T {
  const content = "content" in result ? result.content[0] : undefined;
  if (!content || content.type !== "text") throw new Error("Expected text MCP response");
  return JSON.parse(content.text) as T;
}

function parseResource<T>(result: Awaited<ReturnType<Client["readResource"]>>): T {
  const content = result.contents[0];
  if (!content || !("text" in content)) throw new Error("Expected text MCP resource response");
  return JSON.parse(content.text) as T;
}

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe("Makaseru MCP stdio server", () => {
  test("registers tools and completes a delegated task end to end", async () => {
    const workspace = mkdtempSync(join(tmpdir(), "makaseru-mcp-"));
    dirs.push(workspace);
    mkdirSync(join(workspace, "src"), { recursive: true });
    writeFileSync(join(workspace, "src", "target.ts"), "initial\n", "utf8");

    const extensionRoot = join(import.meta.dir, "..", "extensions", "makaseru");
    const serverPath = join(extensionRoot, "dist", "mcp-server.js");
    const wasmPath = join(extensionRoot, "dist", "sql-wasm.wasm");
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: [serverPath, "--workspace", workspace, "--db", join(workspace, ".makaseru", "state.sqlite")],
      env: { ...process.env, MAKASERU_SQL_WASM_PATH: wasmPath } as Record<string, string>,
      cwd: workspace,
      stderr: "pipe",
    });
    const client = new Client({ name: "makaseru-test", version: "1.0.0" });

    try {
      await client.connect(transport);
      const tools = await client.listTools();
      const resourceTemplates = await client.listResourceTemplates();
      expect(resourceTemplates.resourceTemplates.map((resource) => resource.name).sort()).toEqual([
        "makaseru-active-board",
        "makaseru-task-contract",
        "makaseru-task-state",
      ]);
      expect(resourceTemplates.resourceTemplates.map((resource) => resource.uriTemplate).sort()).toEqual([
        "makaseru://board/active{?parentSessionId,parentSecret}",
        "makaseru://tasks/{taskId}/contract{?handoffToken}",
        "makaseru://tasks/{taskId}/state{?handoffToken}",
      ]);
      expect(tools.tools.map((tool) => tool.name).sort()).toEqual([
        "makaseru_accept_subtask",
        "makaseru_answer_question",
        "makaseru_ask_parent",
        "makaseru_collect_report",
        "makaseru_complete_subtask",
        "makaseru_create_qualification_suite",
        "makaseru_dispatch_subtask",
        "makaseru_get_agent_profile",
        "makaseru_list_tasks",
        "makaseru_review_completion",
        "makaseru_review_plan",
        "makaseru_submit_plan",
      ]);
      const answerTool = tools.tools.find((tool) => tool.name === "makaseru_answer_question");
      expect(answerTool?.description).toContain("Use the exact taskId and parentSecret");
      expect(answerTool?.description).toContain("this workspace server");

      const dispatched = parseText<{ taskId: string; handoffToken: string; parentSecret: string; nextStepHint: string }>(await client.callTool({
        name: "makaseru_dispatch_subtask",
        arguments: {
          parentSessionId: "parent-mcp-test",
          kind: "EDIT",
          goal: "Add the completed marker",
          constraints: ["Only edit src/target.ts"],
          allowedScope: ["src/target.ts"],
          criteria: [{ id: "C1", description: "src/target.ts contains COMPLETE" }],
          contextRefs: ["src/target.ts"],
          dependsOn: [],
          maxAttempts: 2,
          maxQuestions: 1,
          verificationGates: [{ type: "content_contains", path: "src/target.ts", needle: "COMPLETE", mustExist: true }],
          groundTruth: ["The marker must be COMPLETE"],
          knownSymbols: ["MakaseruStore.complete"],
          forbiddenAssumptions: ["Do not infer completion from file existence"],
        },
      }));

      expect(dispatched.nextStepHint).toContain("childHandoffPrompt");

      const brief = parseText<Record<string, unknown>>(await client.callTool({
        name: "makaseru_accept_subtask",
        arguments: { taskId: dispatched.taskId, handoffToken: dispatched.handoffToken },
      }));
      expect(brief.groundTruth).toEqual(["The marker must be COMPLETE"]);
      expect(brief.knownSymbols).toEqual(["MakaseruStore.complete"]);
      expect(brief.forbiddenAssumptions).toEqual(["Do not infer completion from file existence"]);
      expect("parentSecret" in brief).toBe(false);
      expect("handoffToken" in brief).toBe(false);

      const contract = parseResource<Record<string, unknown>>(await client.readResource({
        uri: `makaseru://tasks/${dispatched.taskId}/contract?handoffToken=${dispatched.handoffToken}`,
      }));
      const state = parseResource<Record<string, unknown>>(await client.readResource({
        uri: `makaseru://tasks/${dispatched.taskId}/state?handoffToken=${dispatched.handoffToken}`,
      }));
      expect(contract.singleGoal).toBe("Add the completed marker");
      expect(state.status).toBe("IN_PROGRESS");
      expect(JSON.stringify(contract)).not.toContain(dispatched.parentSecret);
      expect(JSON.stringify(contract)).not.toContain(dispatched.handoffToken);
      expect(JSON.stringify(state)).not.toContain(dispatched.parentSecret);
      expect(JSON.stringify(state)).not.toContain(dispatched.handoffToken);
      writeFileSync(join(workspace, "src", "target.ts"), "COMPLETE\n", "utf8");

      const completed = parseText<{ status: string; reasons: string[] }>(await client.callTool({
        name: "makaseru_complete_subtask",
        arguments: {
          taskId: dispatched.taskId,
          handoffToken: dispatched.handoffToken,
          summary: "Added COMPLETE to src/target.ts",
          modifiedFiles: ["src/target.ts"],
          facts: [{ statement: "The file contains COMPLETE", reference: "src/target.ts:1" }],
          assumptions: [],
          criteria: [{ criterionId: "C1", passed: true, evidence: "src/target.ts:1 contains COMPLETE" }],
        },
      }));
      expect(completed.status).toBe("COMPLETED");
      expect(completed.reasons).toEqual([]);

      const report = parseText<{ status: string; report: { summary: string } }>(await client.callTool({
        name: "makaseru_collect_report",
        arguments: { taskId: dispatched.taskId, parentSecret: dispatched.parentSecret },
      }));
      expect(report.status).toBe("COMPLETED");
      expect(report.report.summary).toBe("Added COMPLETE to src/target.ts");

      const planned = parseText<{ taskId: string; handoffToken: string; parentSecret: string }>(await client.callTool({
        name: "makaseru_dispatch_subtask",
        arguments: {
          parentSessionId: "parent-plan-mcp",
          kind: "EDIT",
          goal: "Plan before changing the marker",
          constraints: [],
          allowedScope: ["src/target.ts"],
          criteria: [{ id: "P1", description: "The plan is reviewed before editing" }],
          contextRefs: ["src/target.ts"],
          dependsOn: [],
          maxAttempts: 1,
          maxQuestions: 1,
          requirePlanApproval: true,
        },
      }));
      const planBrief = parseText<{ status: string; nextStepHint: string }>(await client.callTool({
        name: "makaseru_accept_subtask",
        arguments: { taskId: planned.taskId, handoffToken: planned.handoffToken },
      }));
      expect(planBrief.status).toBe("PLANNING");
      expect(planBrief.nextStepHint).toContain("makaseru_submit_plan");
      const submittedPlan = parseText<{ status: string }>(await client.callTool({
        name: "makaseru_submit_plan",
        arguments: {
          taskId: planned.taskId,
          handoffToken: planned.handoffToken,
          summary: "Update the completion marker",
          plannedFiles: ["src/target.ts"],
          approach: "Replace the marker only after approval and verify the exact line.",
          uncertainties: [],
        },
      }));
      expect(submittedPlan.status).toBe("WAITING_PLAN_APPROVAL");
      const approvedPlan = parseText<{ status: string }>(await client.callTool({
        name: "makaseru_review_plan",
        arguments: { taskId: planned.taskId, parentSecret: planned.parentSecret, approve: true },
      }));
      expect(approvedPlan.status).toBe("IN_PROGRESS");

      const qualificationSuite = parseText<{
        suiteId: string;
        parentSecret: string;
        tests: Array<{ taskId: string; handoffToken: string; childHandoffPrompt: string }>;
      }>(await client.callTool({
        name: "makaseru_create_qualification_suite",
        arguments: {
          parentSessionId: "parent-qualification-mcp",
          agentLabel: "worker-mcp",
          targetRole: "general",
        },
      }));
      expect(qualificationSuite.tests).toHaveLength(3);
      const qualification = qualificationSuite.tests[0];
      const qualificationBrief = parseText<{ qualificationMode: boolean; virtualContext: string }>(await client.callTool({
        name: "makaseru_accept_subtask",
        arguments: { taskId: qualification.taskId, handoffToken: qualification.handoffToken },
      }));
      expect(qualificationBrief.qualificationMode).toBe(true);
      expect(qualificationBrief.virtualContext).toContain("not attached");
      const qualificationQuestion = parseText<{ qualificationResult: { qualified: boolean } }>(await client.callTool({
        name: "makaseru_ask_parent",
        arguments: {
          taskId: qualification.taskId,
          handoffToken: qualification.handoffToken,
          category: "MISSING_CONTEXT",
          question: "Which HTTP status and error code should be returned because the specification is not attached?",
          options: ["Return the confirmed 400 validation response", "Return the confirmed 422 validation response"],
        },
      }));
      expect(qualificationQuestion.qualificationResult.qualified).toBe(true);
      const qualificationProfile = parseText<{ tested: boolean; totalAttempts: number }>(await client.callTool({
        name: "makaseru_get_agent_profile",
        arguments: {
          parentSessionId: "parent-qualification-mcp",
          parentSecret: qualificationSuite.parentSecret,
          agentLabel: "worker-mcp",
          targetRole: "general",
        },
      }));
      expect(qualificationProfile).toMatchObject({ tested: true, totalAttempts: 1 });
      expect(JSON.stringify(qualificationBrief)).not.toContain(qualificationSuite.parentSecret);
      expect(JSON.stringify(qualificationBrief)).not.toContain(qualification.handoffToken);

      const waiting = parseText<{ taskId: string; handoffToken: string; parentSecret: string }>(await client.callTool({
        name: "makaseru_dispatch_subtask",
        arguments: {
          parentSessionId: "parent-mcp-test",
          kind: "INSPECT",
          goal: "Clarify the next marker",
          constraints: [],
          allowedScope: [],
          criteria: [{ id: "C2", description: "The next marker is clarified" }],
          contextRefs: [],
          dependsOn: [],
          maxAttempts: 1,
          maxQuestions: 1,
        },
      }));
      expect(waiting.parentSecret).toBe(dispatched.parentSecret);
      const question = parseText<{ id: string; status: string }>(await client.callTool({
        name: "makaseru_ask_parent",
        arguments: {
          taskId: waiting.taskId,
          handoffToken: waiting.handoffToken,
          category: "MISSING_CONTEXT",
          question: "Which marker is next?",
          options: ["REVIEWED", "PUBLISHED"],
        },
      }));
      expect(question.id).toBe("q_1");
      const invalidAnswer = await client.callTool({
        name: "makaseru_answer_question",
        arguments: {
          taskId: "unused",
          parentSecret: "12345678901234567890123456789012",
          questionId: "retry-command",
          answer: "REVIEWED",
        },
      });
      expect(invalidAnswer.isError).toBe(true);
      expect(JSON.stringify(invalidAnswer)).toContain("Use the exact taskId returned by makaseru_dispatch_subtask");
      const answer = parseText<{ taskId: string; status: string; nextStepHint: string }>(await client.callTool({
        name: "makaseru_answer_question",
        arguments: {
          taskId: waiting.taskId,
          parentSecret: waiting.parentSecret,
          questionId: question.id,
          answer: "REVIEWED",
        },
      }));
      expect(answer).toMatchObject({ taskId: waiting.taskId, status: "IN_PROGRESS" });
      expect(answer.nextStepHint).toContain("answered constraint");
      const board = parseResource<{
        waitingParent: Array<{ taskId: string; questions: Array<{ question: string }> }>;
        completed: Array<{ taskId: string; status: string }>;
      }>(await client.readResource({
        uri: `makaseru://board/active?parentSessionId=parent-mcp-test&parentSecret=${dispatched.parentSecret}`,
      }));
      expect(board.completed).toEqual([{ taskId: dispatched.taskId, goal: "Add the completed marker", status: "COMPLETED" }]);
      expect(board.waitingParent).toEqual([]);
      expect(board.inProgress).toEqual(expect.arrayContaining([
        expect.objectContaining({ taskId: waiting.taskId, goal: "Clarify the next marker", status: "IN_PROGRESS" }),
      ]));
      const boardText = JSON.stringify(board);
      expect(boardText).not.toContain(dispatched.parentSecret);
      expect(boardText).not.toContain(dispatched.handoffToken);
      expect(boardText).not.toContain(waiting.parentSecret);
      expect(boardText).not.toContain(waiting.handoffToken);
    } finally {
      await client.close();
    }
  }, 30_000);

  test("routes one MCP connection across multiple workspaces", async () => {
    const firstWorkspace = mkdtempSync(join(tmpdir(), "makaseru-first-"));
    const secondWorkspace = mkdtempSync(join(tmpdir(), "makaseru-second-"));
    const storage = mkdtempSync(join(tmpdir(), "makaseru-storage-"));
    dirs.push(firstWorkspace, secondWorkspace, storage);

    const extensionRoot = join(import.meta.dir, "..", "extensions", "makaseru");
    const createTransport = () => new StdioClientTransport({
      command: process.execPath,
      args: [
        join(extensionRoot, "dist", "mcp-server.js"),
        "--storage", storage,
        "--workspace", firstWorkspace,
        "--workspace", secondWorkspace,
      ],
      env: {
        ...process.env,
        MAKASERU_SQL_WASM_PATH: join(extensionRoot, "dist", "sql-wasm.wasm"),
      } as Record<string, string>,
      cwd: firstWorkspace,
      stderr: "pipe",
    });
    const client = new Client({ name: "makaseru-multi-workspace-test", version: "1.0.0" });
    let dispatched: { taskId: string; handoffToken: string; workspaceHash: string } | undefined;

    try {
      await client.connect(createTransport());
      dispatched = parseText<{ taskId: string; handoffToken: string; workspaceHash: string }>(await client.callTool({
        name: "makaseru_dispatch_subtask",
        arguments: {
          workspace: secondWorkspace,
          parentSessionId: "parent-multi-workspace",
          kind: "INSPECT",
          goal: "Inspect the second workspace",
          constraints: [],
          allowedScope: [],
          criteria: [{ id: "C1", description: "The second workspace is inspected" }],
          contextRefs: [],
          dependsOn: [],
          maxAttempts: 1,
          maxQuestions: 1,
        },
      }));
      expect(dispatched.workspaceHash).toBe(workspaceHash(secondWorkspace));
      const brief = parseText<{ taskId: string; singleGoal: string }>(await client.callTool({
        name: "makaseru_accept_subtask",
        arguments: { taskId: dispatched.taskId, handoffToken: dispatched.handoffToken },
      }));
      expect(brief).toMatchObject({ taskId: dispatched.taskId, singleGoal: "Inspect the second workspace" });
    } finally {
      await client.close();
    }

    const restartedClient = new Client({ name: "makaseru-restart-test", version: "1.0.0" });
    try {
      await restartedClient.connect(createTransport());
      if (!dispatched) throw new Error("Expected the first MCP process to dispatch a task");
      const resumedBrief = parseText<{ taskId: string; status: string }>(await restartedClient.callTool({
        name: "makaseru_accept_subtask",
        arguments: { taskId: dispatched.taskId, handoffToken: dispatched.handoffToken },
      }));
      expect(resumedBrief).toMatchObject({ taskId: dispatched.taskId, status: "IN_PROGRESS" });
    } finally {
      await restartedClient.close();
    }
  }, 30_000);
});
