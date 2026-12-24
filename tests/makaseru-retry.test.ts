import { describe, expect, test } from "bun:test";
import { classifyVerificationFailures, createRetryFeedback } from "../src/makaseru/retry";

describe("TaskGate retry policy", () => {
  test("retries only objective command verification failures", () => {
    expect(classifyVerificationFailures([
      "GATE_CMD_FAILED: bun test failed with exit 1",
      "MISSING_FACTS",
    ])).toEqual({ retryable: [], escalate: [
      "GATE_CMD_FAILED: bun test failed with exit 1",
      "MISSING_FACTS",
    ] });

    expect(classifyVerificationFailures([
      "GATE_CMD_FAILED: bun test failed with exit 1",
    ])).toEqual({
      retryable: ["GATE_CMD_FAILED: bun test failed with exit 1"],
      escalate: [],
    });
  });

  test("never retries scope, evidence, plan, or gate-policy failures", () => {
    const reasons = [
      "SCOPE_VIOLATION: src/outside.ts",
      "PLAN_SCOPE_VIOLATION: src/outside.ts",
      "UNREPORTED_CHANGE: src/app.ts",
      "MISSING_CRITERION: C1",
      "CRITERION_FAILED: C1",
      "GATE_CMD_FORBIDDEN: curl",
      "GATE_NO_ACTUAL_CHANGE",
    ];

    expect(classifyVerificationFailures(reasons)).toEqual({ retryable: [], escalate: reasons });
  });

  test("builds bounded retry feedback without exposing command output beyond the tail", () => {
    const reason = `GATE_CMD_FAILED: bun ${"x".repeat(2_000)}`;
    expect(createRetryFeedback(1, 2, [reason])).toEqual({
      attempt: 1,
      maxAutoRetries: 2,
      reasonCount: 1,
      prompt: expect.stringContaining("Retry 1 of 2: rerun the same verification command after repairing the reported command failure."),
    });
    expect(createRetryFeedback(1, 2, [reason]).prompt.length).toBeLessThan(800);
  });
});
