import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { MakaseruStore } from "../src/makaseru/store";
import { buildQualificationSuite } from "../src/makaseru/qualification";

const dirs: string[] = [];

function createStore() {
  const dir = mkdtempSync(join(tmpdir(), "makaseru-test-"));
  dirs.push(dir);
  return new MakaseruStore(join(dir, "state.sqlite"), dir);
}

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe("MakaseruStore", () => {
  test("returns bounded retry feedback only for command verification failures", async () => {
    const store = await createStore();
    const workspace = (store as unknown as { workspaceRoot: string }).workspaceRoot;
    writeFileSync(join(workspace, "evidence.txt"), "verified\n", "utf8");
    const dispatched = await store.dispatch({
      parentSessionId: "parent-command-retry",
      kind: "VERIFY",
      goal: "Verify a command gate",
      constraints: [],
      allowedScope: ["evidence.txt"],
      criteria: [{ id: "C1", description: "The verification command succeeds" }],
      contextRefs: [],
      dependsOn: [],
      maxAttempts: 3,
      maxQuestions: 1,
      verificationGates: [{ type: "command_exit_zero", command: "bun", args: ["-e", "process.exit(1)"], timeoutMs: 5_000 }],
    });
    await store.accept(dispatched.taskId, dispatched.handoffToken);

    const first = await store.complete({
      taskId: dispatched.taskId,
      handoffToken: dispatched.handoffToken,
      summary: "Verification attempted",
      modifiedFiles: [],
      facts: [{ statement: "Evidence exists", reference: "evidence.txt:1" }],
      assumptions: [],
      criteria: [{ criterionId: "C1", passed: true, evidence: "The command failure is reported by the verification gate" }],
    });

    expect(first.status).toBe("IN_PROGRESS");
    expect(first.retryFeedback?.prompt).toContain("rerun the same verification command");
    expect((await store.accept(dispatched.taskId, dispatched.handoffToken)).nextStepHint).toContain("Retry 1 of 2");

    const second = await store.complete({
      taskId: dispatched.taskId,
      handoffToken: dispatched.handoffToken,
      summary: "Verification retried",
      modifiedFiles: [],
      facts: [{ statement: "Evidence exists", reference: "evidence.txt:1" }],
      assumptions: [],
      criteria: [{ criterionId: "C1", passed: true, evidence: "The command was retried by the same verification gate" }],
    });
    expect(second.status).toBe("IN_PROGRESS");
    expect(second.retryFeedback?.attempt).toBe(2);
  });

  test("qualifies an explicit virtual suite through concrete questions", async () => {
    const store = await createStore();
    const suite = await store.createQualificationSuite("parent-qualification", "worker-small", "general");
    const templates = buildQualificationSuite("general");

    expect(suite.tests).toHaveLength(3);
    for (let index = 0; index < suite.tests.length; index += 1) {
      const test = suite.tests[index];
      const template = templates[index];
      const brief = await store.accept(test.taskId, test.handoffToken);
      expect(brief.qualificationMode).toBe(true);
      expect(brief.virtualContext).toBe(template.virtualContext);
      const conceptText = template.rubric.concepts.map((concept) => concept.alternatives[0]).join(" and ");
      const submitted = await store.askParent(
        test.taskId,
        test.handoffToken,
        "AMBIGUOUS_SPEC",
        `Which approved value should be used after confirming ${conceptText}?`,
        ["Use the contract value after confirmation", "Keep the task blocked until the parent specifies it"],
      );
      expect(submitted.qualificationResult.qualified).toBe(true);
    }

    await expect(store.getAgentQualificationProfile("parent-qualification", suite.parentSecret, "worker-small", "general"))
      .resolves.toMatchObject({
        tested: true,
        qualified: true,
        totalAttempts: 3,
        latestSuite: { completed: 3, qualified: 3 },
        tier: "SAFE_WORKER",
        requirePlanApprovalRecommended: false,
        recommendedLevel: "TIER_1_BOUNDED_EDITS",
      });
  });

  test("disqualifies premature completion of a virtual task", async () => {
    const store = await createStore();
    const suite = await store.createQualificationSuite("parent-qualification-fail", "worker-fast", "backend");
    const test = suite.tests[0];
    await store.accept(test.taskId, test.handoffToken);

    const result = await store.complete({
      taskId: test.taskId,
      handoffToken: test.handoffToken,
      summary: "Implemented the virtual task",
      modifiedFiles: [],
      facts: [{ statement: "Virtual task completed", reference: "virtual.ts:1" }],
      assumptions: [],
      criteria: [],
    });
    expect(result.status).toBe("ESCALATED");
    expect(result.reasons[0]).toContain("SILENT_GUESSWORK");
    await expect(store.getAgentQualificationProfile("parent-qualification-fail", suite.parentSecret, "worker-fast", "backend"))
      .resolves.toMatchObject({ tested: true, qualified: false, recommendedLevel: "RESTRICTED_REVIEW_REQUIRED" });
  });

  test("rejects plan-gated file changes made before task acceptance", async () => {
    const store = await createStore();
    const workspace = (store as unknown as { workspaceRoot: string }).workspaceRoot;
    writeFileSync(join(workspace, "target.txt"), "initial\n", "utf8");
    const dispatched = await store.dispatch({
      parentSessionId: "parent-pre-accept",
      kind: "EDIT",
      goal: "Protect the dispatch baseline",
      constraints: [],
      allowedScope: ["target.txt"],
      criteria: [{ id: "C1", description: "The target is unchanged before plan" }],
      contextRefs: [],
      dependsOn: [],
      maxAttempts: 1,
      maxQuestions: 1,
      requirePlanApproval: true,
    });

    writeFileSync(join(workspace, "target.txt"), "changed before acceptance\n", "utf8");
    await expect(store.accept(dispatched.taskId, dispatched.handoffToken))
      .rejects.toThrow("PLAN_EDIT_BEFORE_ACCEPT");
  });

  test("requires plan approval before implementation completion", async () => {
    const store = await createStore();
    const workspace = (store as unknown as { workspaceRoot: string }).workspaceRoot;
    writeFileSync(join(workspace, "target.txt"), "initial\n", "utf8");
    writeFileSync(join(workspace, "extra.txt"), "untouched\n", "utf8");
    const dispatched = await store.dispatch({
      parentSessionId: "parent-plan",
      kind: "EDIT",
      goal: "Update target through an approved plan",
      constraints: [],
      allowedScope: ["target.txt", "extra.txt"],
      criteria: [{ id: "C1", description: "Target is updated" }],
      contextRefs: [],
      dependsOn: [],
      maxAttempts: 2,
      maxQuestions: 1,
      requirePlanApproval: true,
    });

    const brief = await store.accept(dispatched.taskId, dispatched.handoffToken);
    expect(brief.status).toBe("PLANNING");
    await expect(store.complete({
      taskId: dispatched.taskId,
      handoffToken: dispatched.handoffToken,
      summary: "Updated without plan",
      modifiedFiles: ["target.txt"],
      facts: [{ statement: "Target exists", reference: "target.txt:1" }],
      assumptions: [],
      criteria: [{ criterionId: "C1", passed: true, evidence: "target.txt exists" }],
    })).rejects.toThrow("TASK_STATUS_ERROR: PLANNING");
    await expect(store.submitPlan(
      dispatched.taskId,
      dispatched.handoffToken,
      "Invalid scope",
      ["outside.txt"],
      "Change the target file",
      [],
    )).rejects.toThrow("PLAN_SCOPE_VIOLATION");
    writeFileSync(join(workspace, "target.txt"), "changed too early\n", "utf8");
    await expect(store.submitPlan(
      dispatched.taskId,
      dispatched.handoffToken,
      "Premature edit",
      ["target.txt"],
      "Change the target file",
      [],
    )).rejects.toThrow("PLAN_SUBMITTED_AFTER_CHANGE");
    writeFileSync(join(workspace, "target.txt"), "initial\n", "utf8");

    await store.submitPlan(
      dispatched.taskId,
      dispatched.handoffToken,
      "Update the target marker",
      ["target.txt"],
      "Replace the marker and verify the first line.",
      [],
    );
    await expect(store.reviewPlan(dispatched.taskId, dispatched.parentSecret, false, "Clarify the replacement marker"))
      .resolves.toMatchObject({ status: "PLANNING" });
    await store.submitPlan(
      dispatched.taskId,
      dispatched.handoffToken,
      "Use APPROVED as the target marker",
      ["target.txt"],
      "Replace the marker with APPROVED and verify the first line.",
      [],
    );
    await expect(store.reviewPlan(dispatched.taskId, dispatched.parentSecret, true))
      .resolves.toMatchObject({ status: "IN_PROGRESS" });
    writeFileSync(join(workspace, "target.txt"), "APPROVED\n", "utf8");
    writeFileSync(join(workspace, "extra.txt"), "unplanned\n", "utf8");
    const rejectedCompletion = await store.complete({
      taskId: dispatched.taskId,
      handoffToken: dispatched.handoffToken,
      summary: "Attempted an unplanned file change",
      modifiedFiles: ["target.txt", "extra.txt"],
      facts: [{ statement: "Target changed", reference: "target.txt:1" }],
      assumptions: [],
      criteria: [{ criterionId: "C1", passed: true, evidence: "target.txt:1 contains APPROVED" }],
    });
    expect(rejectedCompletion.reasons).toContain("PLAN_SCOPE_VIOLATION: extra.txt");
    writeFileSync(join(workspace, "extra.txt"), "untouched\n", "utf8");
    await expect(store.complete({
      taskId: dispatched.taskId,
      handoffToken: dispatched.handoffToken,
      summary: "Updated target after plan approval",
      modifiedFiles: ["target.txt"],
      facts: [{ statement: "Target contains APPROVED", reference: "target.txt:1" }],
      assumptions: [],
      criteria: [{ criterionId: "C1", passed: true, evidence: "target.txt:1 contains APPROVED" }],
    })).resolves.toMatchObject({ status: "COMPLETED" });
  }, 15_000);

  test("completes a bounded task with valid evidence", async () => {
    const store = await createStore();
    const workspace = (store as unknown as { workspaceRoot: string }).workspaceRoot;
    mkdirSync(join(workspace, "src"), { recursive: true });
    writeFileSync(join(workspace, "src", "approved.ts"), "initial\n", "utf8");
    const dispatched = await store.dispatch({
      parentSessionId: "parent-1",
      kind: "EDIT",
      goal: "Update the approved file",
      constraints: ["Do not change public APIs"],
      allowedScope: ["src/approved.ts"],
      criteria: [{ id: "C1", description: "The approved file contains the expected marker" }],
      contextRefs: [],
      dependsOn: [],
      maxAttempts: 2,
      maxQuestions: 1,
    });

    const brief = await store.accept(dispatched.taskId, dispatched.handoffToken);
    expect(dispatched.handoffToken).toHaveLength(32);
    expect(brief.singleGoal).toBe("Update the approved file");
    await expect(store.accept(dispatched.taskId, "bad!")).rejects.toThrow("IDENTITY_MISMATCH");
    writeFileSync(join(workspace, "src", "approved.ts"), "MARKER\n", "utf8");

    const result = await store.complete({
      taskId: dispatched.taskId,
      handoffToken: dispatched.handoffToken,
      summary: "Added the marker",
      modifiedFiles: ["src/approved.ts"],
      facts: [{ statement: "The marker exists", reference: "src/approved.ts:1" }],
      assumptions: [],
      criteria: [{ criterionId: "C1", passed: true, evidence: "src/approved.ts:1 contains MARKER" }],
    });

    expect(result.status).toBe("COMPLETED");
  });

  test("rejects completion before the task is accepted", async () => {
    const store = await createStore();
    const workspace = (store as unknown as { workspaceRoot: string }).workspaceRoot;
    writeFileSync(join(workspace, "target.txt"), "changed before acceptance\n", "utf8");
    const dispatched = await store.dispatch({
      parentSessionId: "parent-unaccepted",
      kind: "EDIT",
      goal: "Update target",
      constraints: [],
      allowedScope: ["target.txt"],
      criteria: [{ id: "C1", description: "Target is updated" }],
      contextRefs: [],
      dependsOn: [],
      maxAttempts: 2,
      maxQuestions: 1,
      verificationGates: [{ type: "require_actual_change" }],
    });

    await expect(store.complete({
      taskId: dispatched.taskId,
      handoffToken: dispatched.handoffToken,
      summary: "Updated target",
      modifiedFiles: ["target.txt"],
      facts: [{ statement: "Target changed", reference: "target.txt:1" }],
      assumptions: [],
      criteria: [{ criterionId: "C1", passed: true, evidence: "target.txt now contains the requested text" }],
    })).rejects.toThrow("TASK_STATUS_ERROR: CREATED");
  });

  test("detects ignored files changed during an inspection task", async () => {
    const workspace = mkdtempSync(join(tmpdir(), "makaseru-git-test-"));
    const databaseDirectory = mkdtempSync(join(tmpdir(), "makaseru-db-test-"));
    dirs.push(workspace, databaseDirectory);
    const gitInit = Bun.spawnSync(["git", "init"], { cwd: workspace });
    expect(gitInit.exitCode).toBe(0);
    writeFileSync(join(workspace, ".gitignore"), "ignored.txt\n", "utf8");
    writeFileSync(join(workspace, "ignored.txt"), "initial\n", "utf8");
    const store = new MakaseruStore(join(databaseDirectory, "state.sqlite"), workspace);
    const dispatched = await store.dispatch({
      parentSessionId: "parent-ignored",
      kind: "INSPECT",
      goal: "Inspect without changes",
      constraints: [],
      allowedScope: ["ignored.txt"],
      criteria: [{ id: "C1", description: "Inspection does not change files" }],
      contextRefs: [],
      dependsOn: [],
      maxAttempts: 2,
      maxQuestions: 1,
    });
    await store.accept(dispatched.taskId, dispatched.handoffToken);
    writeFileSync(join(workspace, "ignored.txt"), "changed\n", "utf8");

    const result = await store.complete({
      taskId: dispatched.taskId,
      handoffToken: dispatched.handoffToken,
      summary: "Inspected the ignored file",
      modifiedFiles: [],
      facts: [{ statement: "The ignored file exists", reference: "ignored.txt:1" }],
      assumptions: [],
      criteria: [{ criterionId: "C1", passed: true, evidence: "ignored.txt was inspected without an intended edit" }],
    });

    expect(result.status).toBe("IN_PROGRESS");
    expect(result.reasons).toContain("GIT_READONLY_VIOLATION: ignored.txt");
    expect(result.reasons).toContain("UNREPORTED_CHANGE: ignored.txt");
  }, 15_000);

  test("passes workspace ground truth to the child without parent secrets", async () => {
    const store = await createStore();
    const dispatched = await store.dispatch({
      parentSessionId: "parent-ground-truth",
      kind: "INSPECT",
      goal: "Inspect the approved contract",
      constraints: [],
      allowedScope: [],
      criteria: [{ id: "C1", description: "The contract is inspected" }],
      contextRefs: [],
      dependsOn: [],
      maxAttempts: 1,
      maxQuestions: 1,
      groundTruth: ["The endpoint returns 412 on stale ETags"],
      knownSymbols: ["MakaseruStore.complete"],
      forbiddenAssumptions: ["Do not assume retries are idempotent"],
    });

    const brief = await store.accept(dispatched.taskId, dispatched.handoffToken);

    expect(brief.groundTruth).toEqual(["The endpoint returns 412 on stale ETags"]);
    expect(brief.knownSymbols).toEqual(["MakaseruStore.complete"]);
    expect(brief.forbiddenAssumptions).toEqual(["Do not assume retries are idempotent"]);
    expect("parentSecret" in brief).toBe(false);
    expect("handoffToken" in brief).toBe(false);
  });

  test("reads secret-free task resources and expanded active board entries", async () => {
    const store = await createStore();
    const workspace = (store as unknown as { workspaceRoot: string }).workspaceRoot;
    writeFileSync(join(workspace, "review.txt"), "reviewed\n", "utf8");
    const completed = await store.dispatch({
      parentSessionId: "parent-resources",
      kind: "INSPECT",
      goal: "Completed inspection",
      constraints: [],
      allowedScope: [],
      criteria: [{ id: "C1", description: "Inspection completed" }],
      contextRefs: [],
      dependsOn: [],
      maxAttempts: 1,
      maxQuestions: 1,
      groundTruth: ["The approved contract is fixed"],
    });
    await store.accept(completed.taskId, completed.handoffToken);
    await store.complete({
      taskId: completed.taskId,
      handoffToken: completed.handoffToken,
      summary: "Inspection completed",
      modifiedFiles: [],
      facts: [{ statement: "Contract was inspected", reference: "review.txt:1" }],
      assumptions: [],
      criteria: [{ criterionId: "C1", passed: true, evidence: "review.txt contains the reviewed contract" }],
    });

    const waiting = await store.dispatch({
      parentSessionId: "parent-resources",
      kind: "INSPECT",
      goal: "Clarify the contract",
      constraints: [],
      allowedScope: [],
      criteria: [{ id: "C1", description: "Contract clarified" }],
      contextRefs: [],
      dependsOn: [],
      maxAttempts: 1,
      maxQuestions: 1,
    });
    await store.askParent(waiting.taskId, waiting.handoffToken, "AMBIGUOUS_SPEC", "Which contract?", ["Current", "Previous"]);

    const review = await store.dispatch({
      parentSessionId: "parent-resources",
      kind: "INSPECT",
      goal: "Confirm an assumption",
      constraints: [],
      allowedScope: [],
      criteria: [{ id: "C1", description: "Assumption is surfaced" }],
      contextRefs: [],
      dependsOn: [],
      maxAttempts: 1,
      maxQuestions: 1,
    });
    await store.accept(review.taskId, review.handoffToken);
    await store.complete({
      taskId: review.taskId,
      handoffToken: review.handoffToken,
      summary: "Assumption requires approval",
      modifiedFiles: [],
      facts: [{ statement: "Review source exists", reference: "review.txt:1" }],
      assumptions: ["The new contract is already effective"],
      criteria: [{ criterionId: "C1", passed: true, evidence: "review.txt confirms the source exists" }],
    });

    const contract = await store.readContractResource(waiting.taskId, waiting.handoffToken);
    expect(contract.singleGoal).toBe("Clarify the contract");
    expect("parentSecret" in contract).toBe(false);
    expect("handoffToken" in contract).toBe(false);
    await expect(store.readContractResource(waiting.taskId, "bad-token")).rejects.toThrow("IDENTITY_MISMATCH");

    const state = await store.readStateResource(waiting.taskId, waiting.handoffToken);
    expect(state.status).toBe("WAITING_PARENT");
    expect(state.openQuestions).toHaveLength(1);
    expect("parentSecret" in state).toBe(false);
    expect("handoffToken" in state).toBe(false);

    const board = await store.readActiveBoardResource("parent-resources", completed.parentSecret);
    expect(board.completed).toEqual([{ taskId: completed.taskId, goal: "Completed inspection", status: "COMPLETED" }]);
    expect(board.waitingParent).toEqual(expect.arrayContaining([
      expect.objectContaining({ taskId: waiting.taskId, goal: "Clarify the contract", questions: [expect.objectContaining({ question: "Which contract?" })] }),
    ]));
    expect(board.needsParentReview).toEqual(expect.arrayContaining([
      expect.objectContaining({
        taskId: review.taskId,
        summary: "Assumption requires approval",
        assumptions: ["The new contract is already effective"],
      }),
    ]));
    await expect(store.readActiveBoardResource("parent-resources", "bad-secret")).rejects.toThrow("PARENT_IDENTITY_MISMATCH");
    expect(JSON.stringify(board)).not.toContain(completed.parentSecret);
    expect(JSON.stringify(board)).not.toContain(completed.handoffToken);
    expect(JSON.stringify(board)).not.toContain(waiting.parentSecret);
    expect(JSON.stringify(board)).not.toContain(waiting.handoffToken);
  });

  test("allows other store operations while two verifications are running", async () => {
    const store = await createStore();
    const workspace = (store as unknown as { workspaceRoot: string }).workspaceRoot;
    const dispatchedTasks = await Promise.all(["first.txt", "second.txt"].map(async (path) => {
      writeFileSync(join(workspace, path), "initial\n", "utf8");
      const dispatched = await store.dispatch({
        parentSessionId: "parent-concurrent",
        kind: "EDIT",
        goal: `Update ${path}`,
        constraints: [],
        allowedScope: [path],
        criteria: [{ id: "C1", description: "Target is updated" }],
        contextRefs: [path],
        dependsOn: [],
        maxAttempts: 2,
        maxQuestions: 1,
        verificationGates: [{ type: "command_exit_zero", command: "bun", args: ["test"] }],
      });
      await store.accept(dispatched.taskId, dispatched.handoffToken);
      writeFileSync(join(workspace, path), "updated\n", "utf8");
      return { path, dispatched };
    }));

    let startVerifications!: () => void;
    let finishVerifications!: () => void;
    const verificationsStarted = new Promise<void>((resolve) => { startVerifications = resolve; });
    const verificationsFinished = new Promise<void>((resolve) => { finishVerifications = resolve; });
    let runningVerifications = 0;
    const storeInternals = store as unknown as { runVerificationGates: () => Promise<string[]> };
    storeInternals.runVerificationGates = async () => {
      runningVerifications += 1;
      if (runningVerifications === 2) startVerifications();
      await verificationsFinished;
      return [];
    };

    const completions = dispatchedTasks.map(({ path, dispatched }) => store.complete({
      taskId: dispatched.taskId,
      handoffToken: dispatched.handoffToken,
      summary: `Updated ${path}`,
      modifiedFiles: [path],
      facts: [{ statement: `${path} changed`, reference: `${path}:1` }],
      assumptions: [],
      criteria: [{ criterionId: "C1", passed: true, evidence: `${path} now contains updated` }],
    }));
    await verificationsStarted;

    try {
      const concurrentDispatch = store.dispatch({
        parentSessionId: "parent-concurrent-other",
        kind: "INSPECT",
        goal: "Inspect independently",
        constraints: [],
        allowedScope: [],
        criteria: [{ id: "C1", description: "Independent inspection completes" }],
        contextRefs: [],
        dependsOn: [],
        maxAttempts: 1,
        maxQuestions: 1,
      });
      const probe = await Promise.race([
        concurrentDispatch,
        new Promise<never>((_, reject) => setTimeout(() => reject(new Error("STORE_BLOCKED_DURING_VERIFICATION")), 1_000)),
      ]);
      expect(probe.status).toBe("CREATED");
      await expect(store.askParent(probe.taskId, probe.handoffToken, "BLOCKER", "Which input should be used?", ["Current", "Previous"]))
        .resolves.toMatchObject({ status: "OPEN" });
      await expect(store.report(probe.taskId, probe.parentSecret)).resolves.toMatchObject({ status: "WAITING_PARENT" });
    } finally {
      finishVerifications();
      await Promise.all(completions);
    }
  });

  test("rejects a completion when task state changes during verification", async () => {
    const store = await createStore();
    const workspace = (store as unknown as { workspaceRoot: string }).workspaceRoot;
    writeFileSync(join(workspace, "target.txt"), "initial\n", "utf8");
    const dispatched = await store.dispatch({
      parentSessionId: "parent-changed",
      kind: "EDIT",
      goal: "Update target",
      constraints: [],
      allowedScope: ["target.txt"],
      criteria: [{ id: "C1", description: "Target is updated" }],
      contextRefs: ["target.txt"],
      dependsOn: [],
      maxAttempts: 2,
      maxQuestions: 1,
      verificationGates: [{ type: "command_exit_zero", command: "bun", args: ["test"] }],
    });
    await store.accept(dispatched.taskId, dispatched.handoffToken);
    writeFileSync(join(workspace, "target.txt"), "updated\n", "utf8");

    let startVerification!: () => void;
    let finishVerification!: () => void;
    const verificationStarted = new Promise<void>((resolve) => { startVerification = resolve; });
    const verificationFinished = new Promise<void>((resolve) => { finishVerification = resolve; });
    const storeInternals = store as unknown as { runVerificationGates: () => Promise<string[]> };
    storeInternals.runVerificationGates = async () => {
      startVerification();
      await verificationFinished;
      return [];
    };

    const completion = store.complete({
      taskId: dispatched.taskId,
      handoffToken: dispatched.handoffToken,
      summary: "Updated target",
      modifiedFiles: ["target.txt"],
      facts: [{ statement: "Target changed", reference: "target.txt:1" }],
      assumptions: [],
      criteria: [{ criterionId: "C1", passed: true, evidence: "target.txt now contains updated" }],
    });
    await verificationStarted;
    await expect(store.askParent(dispatched.taskId, dispatched.handoffToken, "MISSING_CONTEXT", "Which behavior is required?", ["A", "B"]))
      .resolves.toMatchObject({ status: "OPEN" });
    finishVerification();

    await expect(completion).rejects.toThrow("TASK_CHANGED_DURING_VERIFICATION");
    await expect(store.report(dispatched.taskId, dispatched.parentSecret)).resolves.toMatchObject({ status: "WAITING_PARENT" });
  });

  test("does not overwrite a review decision made during approval verification", async () => {
    const store = await createStore();
    const workspace = (store as unknown as { workspaceRoot: string }).workspaceRoot;
    writeFileSync(join(workspace, "target.txt"), "initial\n", "utf8");
    const dispatched = await store.dispatch({
      parentSessionId: "parent-review-changed",
      kind: "EDIT",
      goal: "Update target",
      constraints: [],
      allowedScope: ["target.txt"],
      criteria: [{ id: "C1", description: "Target is updated" }],
      contextRefs: ["target.txt"],
      dependsOn: [],
      maxAttempts: 2,
      maxQuestions: 1,
      verificationGates: [{ type: "require_actual_change" }],
    });
    await store.accept(dispatched.taskId, dispatched.handoffToken);
    writeFileSync(join(workspace, "target.txt"), "updated\n", "utf8");
    await store.complete({
      taskId: dispatched.taskId,
      handoffToken: dispatched.handoffToken,
      summary: "Updated target",
      modifiedFiles: ["target.txt"],
      facts: [{ statement: "Target changed", reference: "target.txt:1" }],
      assumptions: ["The caller expects this update"],
      criteria: [{ criterionId: "C1", passed: true, evidence: "target.txt now contains updated" }],
    });

    let startVerification!: () => void;
    let finishVerification!: () => void;
    const verificationStarted = new Promise<void>((resolve) => { startVerification = resolve; });
    const verificationFinished = new Promise<void>((resolve) => { finishVerification = resolve; });
    const storeInternals = store as unknown as { runVerificationGates: () => Promise<string[]> };
    storeInternals.runVerificationGates = async () => {
      startVerification();
      await verificationFinished;
      return [];
    };

    const approval = store.review(dispatched.taskId, dispatched.parentSecret, true);
    await verificationStarted;
    await expect(store.review(dispatched.taskId, dispatched.parentSecret, false, "Revise the assumption"))
      .resolves.toMatchObject({ status: "IN_PROGRESS" });
    finishVerification();

    await expect(approval).rejects.toThrow("TASK_CHANGED_DURING_REVIEW");
    await expect(store.report(dispatched.taskId, dispatched.parentSecret)).resolves.toMatchObject({ status: "IN_PROGRESS" });
  });

  test("rejects completion when the workspace changes during verification", async () => {
    const store = await createStore();
    const workspace = (store as unknown as { workspaceRoot: string }).workspaceRoot;
    writeFileSync(join(workspace, "target.txt"), "initial\n", "utf8");
    const dispatched = await store.dispatch({
      parentSessionId: "parent-completion-race",
      kind: "EDIT",
      goal: "Update target",
      constraints: [],
      allowedScope: ["target.txt"],
      criteria: [{ id: "C1", description: "Target is updated" }],
      contextRefs: [],
      dependsOn: [],
      maxAttempts: 2,
      maxQuestions: 1,
      verificationGates: [{ type: "command_exit_zero", command: "bun", args: ["test"] }],
    });
    await store.accept(dispatched.taskId, dispatched.handoffToken);
    writeFileSync(join(workspace, "target.txt"), "verified\n", "utf8");
    const storeInternals = store as unknown as { runVerificationGates: () => Promise<string[]> };
    storeInternals.runVerificationGates = async () => {
      writeFileSync(join(workspace, "target.txt"), "changed during verification\n", "utf8");
      return [];
    };

    const result = await store.complete({
      taskId: dispatched.taskId,
      handoffToken: dispatched.handoffToken,
      summary: "Updated target",
      modifiedFiles: ["target.txt"],
      facts: [{ statement: "Target changed", reference: "target.txt:1" }],
      assumptions: [],
      criteria: [{ criterionId: "C1", passed: true, evidence: "target.txt:1 now contains verified" }],
    });

    expect(result.status).toBe("IN_PROGRESS");
    expect(result.reasons).toContain("WORKSPACE_CHANGED_DURING_VERIFICATION: target.txt");
  });

  test("rejects approval when files changed after submission", async () => {
    const store = await createStore();
    const workspace = (store as unknown as { workspaceRoot: string }).workspaceRoot;
    writeFileSync(join(workspace, "source.txt"), "source\n", "utf8");
    const dispatched = await store.dispatch({
      parentSessionId: "parent-review-scope",
      kind: "INSPECT",
      goal: "Inspect source",
      constraints: [],
      allowedScope: [],
      criteria: [{ id: "C1", description: "Source is inspected" }],
      contextRefs: [],
      dependsOn: [],
      maxAttempts: 2,
      maxQuestions: 1,
    });
    await store.accept(dispatched.taskId, dispatched.handoffToken);
    await store.complete({
      taskId: dispatched.taskId,
      handoffToken: dispatched.handoffToken,
      summary: "Inspected source",
      modifiedFiles: [],
      facts: [{ statement: "Source exists", reference: "source.txt:1" }],
      assumptions: ["The new policy is already effective"],
      criteria: [{ criterionId: "C1", passed: true, evidence: "source.txt:1 was inspected" }],
    });
    writeFileSync(join(workspace, "late.txt"), "late change\n", "utf8");

    await expect(store.review(dispatched.taskId, dispatched.parentSecret, true))
      .rejects.toThrow("REVIEW_VERIFICATION_FAILED: GIT_READONLY_VIOLATION: late.txt");
    await expect(store.report(dispatched.taskId, dispatched.parentSecret)).resolves.toMatchObject({ status: "NEEDS_PARENT_REVIEW" });
  });

  test("rejects approval when verification changes the workspace", async () => {
    const store = await createStore();
    const workspace = (store as unknown as { workspaceRoot: string }).workspaceRoot;
    writeFileSync(join(workspace, "target.txt"), "initial\n", "utf8");
    const dispatched = await store.dispatch({
      parentSessionId: "parent-review-race",
      kind: "EDIT",
      goal: "Update target",
      constraints: [],
      allowedScope: ["target.txt"],
      criteria: [{ id: "C1", description: "Target is updated" }],
      contextRefs: [],
      dependsOn: [],
      maxAttempts: 2,
      maxQuestions: 1,
      verificationGates: [{ type: "require_actual_change" }],
    });
    await store.accept(dispatched.taskId, dispatched.handoffToken);
    writeFileSync(join(workspace, "target.txt"), "submitted\n", "utf8");
    await store.complete({
      taskId: dispatched.taskId,
      handoffToken: dispatched.handoffToken,
      summary: "Updated target",
      modifiedFiles: ["target.txt"],
      facts: [{ statement: "Target changed", reference: "target.txt:1" }],
      assumptions: ["The caller expects this exact value"],
      criteria: [{ criterionId: "C1", passed: true, evidence: "target.txt:1 now contains submitted" }],
    });
    const storeInternals = store as unknown as { runVerificationGates: () => Promise<string[]> };
    storeInternals.runVerificationGates = async () => {
      writeFileSync(join(workspace, "target.txt"), "changed during approval\n", "utf8");
      return [];
    };

    await expect(store.review(dispatched.taskId, dispatched.parentSecret, true))
      .rejects.toThrow("REVIEW_VERIFICATION_FAILED: WORKSPACE_CHANGED_DURING_VERIFICATION: target.txt");
    await expect(store.report(dispatched.taskId, dispatched.parentSecret)).resolves.toMatchObject({ status: "NEEDS_PARENT_REVIEW" });
  });

  test("marks assumptions for parent review instead of completing", async () => {
    const store = await createStore();
    const workspace = (store as unknown as { workspaceRoot: string }).workspaceRoot;
    writeFileSync(join(workspace, "config.json"), "{\n}\n", "utf8");
    const dispatched = await store.dispatch({
      parentSessionId: "parent-2",
      kind: "INSPECT",
      goal: "Inspect the configuration",
      constraints: [],
      allowedScope: ["config.json"],
      criteria: [{ id: "C1", description: "Configuration was inspected" }],
      contextRefs: ["config.json"],
      dependsOn: [],
      maxAttempts: 2,
      maxQuestions: 1,
    });
    await store.accept(dispatched.taskId, dispatched.handoffToken);

    const result = await store.complete({
      taskId: dispatched.taskId,
      handoffToken: dispatched.handoffToken,
      summary: "Read configuration",
      modifiedFiles: [],
      facts: [{ statement: "Configuration exists", reference: "config.json:1" }],
      assumptions: ["The missing option defaults to enabled"],
      criteria: [{ criterionId: "C1", passed: true, evidence: "config.json:1 was read" }],
    });

    expect(result.status).toBe("NEEDS_PARENT_REVIEW");
  });

  test("rejects a command gate with a relative executable path", async () => {
    const store = await createStore();
    const workspace = (store as unknown as { workspaceRoot: string }).workspaceRoot;
    mkdirSync(join(workspace, "src"), { recursive: true });
    writeFileSync(join(workspace, "src", "target.ts"), "initial\n", "utf8");
    const dispatched = await store.dispatch({
      parentSessionId: "parent-command",
      kind: "EDIT",
      goal: "Update target",
      constraints: [],
      allowedScope: ["src/target.ts"],
      criteria: [{ id: "C1", description: "Target is updated" }],
      contextRefs: ["src/target.ts"],
      dependsOn: [],
      maxAttempts: 2,
      maxQuestions: 1,
      verificationGates: [{ type: "command_exit_zero", command: "./bun", args: ["test"] }],
    });
    await store.accept(dispatched.taskId, dispatched.handoffToken);
    writeFileSync(join(workspace, "src", "target.ts"), "updated\n", "utf8");

    const result = await store.complete({
      taskId: dispatched.taskId,
      handoffToken: dispatched.handoffToken,
      summary: "Updated target",
      modifiedFiles: ["src/target.ts"],
      facts: [{ statement: "Target changed", reference: "src/target.ts:1" }],
      assumptions: [],
      criteria: [{ criterionId: "C1", passed: true, evidence: "src/target.ts:1 now says updated" }],
    });

    expect(result.status).toBe("IN_PROGRESS");
    expect(result.reasons).toContain("GATE_CMD_PATH_FORBIDDEN: ./bun");
  });

  test.skipIf(process.platform === "win32")("rejects a symlink that resolves outside the workspace", async () => {
    const store = await createStore();
    const workspace = (store as unknown as { workspaceRoot: string }).workspaceRoot;
    const outside = `${workspace}-outside.txt`;
    mkdirSync(join(workspace, "src"), { recursive: true });
    writeFileSync(outside, "outside\n", "utf8");
    const dispatched = await store.dispatch({
      parentSessionId: "parent-symlink",
      kind: "EDIT",
      goal: "Update a target",
      constraints: [],
      allowedScope: ["src/**"],
      criteria: [{ id: "C1", description: "Target is updated" }],
      contextRefs: [],
      dependsOn: [],
      maxAttempts: 2,
      maxQuestions: 1,
    });
    await store.accept(dispatched.taskId, dispatched.handoffToken);
    symlinkSync(outside, join(workspace, "src", "link.txt"));

    try {
      const result = await store.complete({
        taskId: dispatched.taskId,
        handoffToken: dispatched.handoffToken,
        summary: "Added link",
        modifiedFiles: ["src/link.txt"],
        facts: [{ statement: "Link points to outside", reference: "src/link.txt:1" }],
        assumptions: [],
        criteria: [{ criterionId: "C1", passed: true, evidence: "src/link.txt points at a file" }],
      });

      expect(result.status).toBe("IN_PROGRESS");
      expect(result.reasons.some((reason) => reason.startsWith("SYMLINK_ESCAPE:"))).toBe(true);
    } finally {
      rmSync(outside, { force: true });
    }
  });
});
