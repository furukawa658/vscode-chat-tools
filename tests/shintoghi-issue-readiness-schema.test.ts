import { describe, expect, test } from "bun:test";
import { analyzeIssue } from "../src/shintoghi/issue-readiness/core";
import { loadProjectPolicy } from "../src/shintoghi/issue-readiness/policy";
import { inputSchema, policySchema, resultSchema } from "../src/shintoghi/issue-readiness/types";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

describe("Issue Readiness schema", () => {
  test("rejects unknown and oversized input at the boundary", () => {
    const valid = { title: "t", body: "b", repositoryPath: "." };
    expect(inputSchema.safeParse(valid).success).toBe(true);
    expect(inputSchema.safeParse({ ...valid, extra: 1 }).success).toBe(false);
    expect(inputSchema.safeParse({ ...valid, body: "あ".repeat(800_000) }).success).toBe(false);
    expect(inputSchema.safeParse({ title: "t", repositoryPath: "." }).success).toBe(false);
  });

  test("accepts no executable, URL, or regular expression policy extensions", () => {
    for (const policy of [{ command: "rm" }, { url: "https://example.com" }, { pattern: ".*" }, { ignoredRules: ["secret-like-content"] }, { ignoredRules: ["unknown"] }]) {
      expect(policySchema.safeParse(policy).success).toBe(false);
    }
    expect(policySchema.safeParse({ ignoredRules: ["scope-missing"], requiredFields: ["影響"] }).success).toBe(true);
  });

  test("returns results matching the output schema", () => {
    const { result } = analyzeIssue({ title: "", body: "", repositoryPath: "." });
    expect(resultSchema.safeParse(result).success).toBe(true);
  });

  test("falls back to the default policy with a warning when the project file is invalid", () => {
    const root = mkdtempSync(join(tmpdir(), "issue-policy-"));
    try {
      expect(loadProjectPolicy(root)).toEqual({ policy: {} });
      writeFileSync(join(root, ".agent-guardians.json"), "{ broken");
      expect(loadProjectPolicy(root).warning).toContain("not valid JSON");
      writeFileSync(join(root, ".agent-guardians.json"), JSON.stringify({ issueReadiness: { requireScope: "no" } }));
      expect(loadProjectPolicy(root).policy).toEqual({});
      expect(loadProjectPolicy(root).warning).toContain("requireScope");
      writeFileSync(join(root, ".agent-guardians.json"), JSON.stringify({ hooks: {}, issueReadiness: { requireScope: false } }));
      expect(loadProjectPolicy(root)).toEqual({ policy: { requireScope: false } });
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
