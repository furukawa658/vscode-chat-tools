import { describe, expect, test } from "bun:test";
import { evaluatePreToolUse, isDestructiveCommand, isProtectedPath, toolCommand, toolPath } from "../src/shintoghi/hook-policy";

const deny = (event: Parameters<typeof evaluatePreToolUse>[0], policy = {}) => evaluatePreToolUse(event, policy);

describe("Agent Guardians Copilot hook policy", () => {
  test("blocks reads of secret-bearing files and keeps documented examples readable", () => {
    expect(deny({ toolName: "read_file", toolArgs: { filePath: "C:/repo/.env.production" } }).permissionDecision).toBe("deny");
    expect(deny({ toolName: "Read", toolArgs: { path: "./.aws/credentials" } }).permissionDecision).toBe("deny");
    expect(deny({ toolName: "read_file", toolArgs: { filePath: ".env.example" } })).toEqual({});
    expect(deny({ toolName: "read_file", toolArgs: { filePath: ".env.example.local" } })).toEqual({});
  });

  test("supports nested tool arguments and explicit path allowlists", () => {
    const event = { toolName: "read_file", toolArgs: { input: { path: "config/app.secret.json" } } };
    expect(toolPath(event)).toBe("config/app.secret.json");
    expect(deny(event, { allowlist: ["config/app.secret.json"] })).toEqual({});
  });

  test("blocks destructive shell and source-control commands", () => {
    for (const command of [
      "rm -rf build",
      "Remove-Item -Recurse -Force .\\tmp",
      "git reset --hard HEAD~1",
      "git clean -fdx",
      "git push --force origin main",
    ]) {
      expect(isDestructiveCommand(command), command).toBe(true);
      expect(deny({ toolName: "run_in_terminal", toolArgs: { command } }).permissionDecision).toBe("deny");
    }
  });

  test("allows ordinary commands and returns no decision without command input", () => {
    expect(deny({ toolName: "run_in_terminal", toolArgs: { command: "git status --short" } })).toEqual({});
    expect(deny({ toolName: "run_in_terminal", toolArgs: {} })).toEqual({});
  });

  test("blocks commands at the configured repeated-failure threshold", () => {
    const event = { toolName: "execute", toolArgs: { input: { command: "bun test tests/focused.test.ts" } } };
    expect(toolCommand(event)).toBe("bun test tests/focused.test.ts");
    expect(evaluatePreToolUse(event, { repeatFailureThreshold: 2 }, {
      failures: [{ command: "bun test tests/focused.test.ts", count: 2, timestamp: 1 }],
    }).permissionDecision).toBe("deny");
  });

  test("rejects invalid custom regular expressions without executing them", () => {
    expect(isProtectedPath(".env", { protectedFilePatterns: ["["] })).toBe(false);
  });
});
