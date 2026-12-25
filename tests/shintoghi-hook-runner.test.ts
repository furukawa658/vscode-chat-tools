import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough, Readable } from "node:stream";
import { runHook } from "../src/shintoghi/hook-runner";

const root = mkdtempSync(join(tmpdir(), "agent-guardians-hook-"));
const statePath = join(root, "state.json");
const originalStatePath = process.env.AGENT_GUARDIANS_HOOK_STATE;

beforeAll(() => {
  process.env.AGENT_GUARDIANS_HOOK_STATE = statePath;
});

afterAll(() => {
  if (originalStatePath === undefined) delete process.env.AGENT_GUARDIANS_HOOK_STATE;
  else process.env.AGENT_GUARDIANS_HOOK_STATE = originalStatePath;
  rmSync(root, { recursive: true, force: true });
});

async function invoke(event: Record<string, unknown>): Promise<Record<string, unknown>> {
  const output = new PassThrough();
  const chunks: Buffer[] = [];
  output.on("data", (chunk: Buffer) => chunks.push(chunk));
  await runHook(Readable.from([JSON.stringify(event)]), output);
  return JSON.parse(Buffer.concat(chunks).toString("utf8")) as Record<string, unknown>;
}

describe("Agent Guardians Copilot hook runner", () => {
  test("denies protected paths and records only aggregate evidence", async () => {
    const result = await invoke({
      hook_event_name: "preToolUse",
      toolName: "read_file",
      toolArgs: { filePath: "secrets/.env.production" },
      cwd: root,
    });
    expect(result.permissionDecision).toBe("deny");
    const state = readFileSync(statePath, "utf8");
    expect(state).toContain('"protectedFile": 1');
    expect(state).not.toContain(".env.production");
  });

  test("hashes normalized repeated commands and blocks the next attempt", async () => {
    const command = "bun test tests/focused.test.ts";
    for (const variant of [command, "bun   test   tests/focused.test.ts", `${command}  `]) {
      await invoke({
        hook_event_name: "postToolUse",
        toolName: "run_in_terminal",
        toolArgs: { command: variant },
        toolResult: { exitCode: 1 },
        cwd: root,
      });
    }
    const result = await invoke({
      hook_event_name: "preToolUse",
      toolName: "run_in_terminal",
      toolArgs: { command },
      cwd: root,
    });
    expect(result.permissionDecision).toBe("deny");
    expect(String(result.permissionDecisionReason)).toContain("3 identical failures");
    expect(readFileSync(statePath, "utf8")).not.toContain(command);
  });

  test("serializes concurrent hook state updates", async () => {
    const command = "bun test tests/concurrent.test.ts";
    await Promise.all(Array.from({ length: 20 }, () => invoke({
      hook_event_name: "postToolUse",
      toolName: "run_in_terminal",
      toolArgs: { command },
      toolResult: { exitCode: 1 },
      cwd: root,
    })));
    const result = await invoke({
      hook_event_name: "preToolUse",
      toolName: "run_in_terminal",
      toolArgs: { command },
      cwd: root,
    });
    expect(String(result.permissionDecisionReason)).toContain("20 identical failures");
  });

  test("recovers a corrupt primary state file from the last backup", async () => {
    writeFileSync(statePath, "{broken", "utf8");
    const result = await invoke({
      hook_event_name: "preToolUse",
      toolName: "read_file",
      toolArgs: { filePath: "secrets/.env" },
      cwd: root,
    });
    expect(result.permissionDecision).toBe("deny");
    const state = JSON.parse(readFileSync(statePath, "utf8")) as { blocked: { protectedFile: number } };
    expect(state.blocked.protectedFile).toBeGreaterThan(1);
  });

  test("clears failure history after a successful execution", async () => {
    const command = "bun test tests/focused.test.ts";
    await invoke({
      hook_event_name: "postToolUse",
      toolName: "run_in_terminal",
      toolArgs: { command },
      toolResponse: { exitCode: 0 },
      cwd: root,
    });
    const result = await invoke({
      hook_event_name: "preToolUse",
      toolName: "run_in_terminal",
      toolArgs: { command },
      cwd: root,
    });
    expect(result).toEqual({});
  });
});
