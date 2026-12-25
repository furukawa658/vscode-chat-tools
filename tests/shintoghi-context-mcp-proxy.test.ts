import { describe, expect, test } from "bun:test";
import { renameExternalTool, renameInternalTool, rewriteClientMessage, rewriteServerMessage } from "../src/shintoghi/context-mcp-proxy";

describe("Agent Guardians Context Guard MCP naming", () => {
  test("exposes a consistent Guard-prefixed public tool surface", () => {
    expect(renameExternalTool("contexttrim_task")).toBe("guard_context_task");
    expect(renameExternalTool("contexttrim_guard")).toBe("guard_context_check");
    expect(renameInternalTool("guard_context_handoff")).toBe("contexttrim_handoff");
  });

  test("rewrites tools/list responses and tools/call requests", () => {
    const list = rewriteServerMessage({
      jsonrpc: "2.0",
      id: 2,
      result: { tools: [{ name: "contexttrim_read", description: "read" }, { name: "other", description: "other" }] },
    }) as { result: { tools: { name: string }[] } };
    expect(list.result.tools.map((tool) => tool.name)).toEqual(["guard_context_read", "other"]);
    const call = rewriteClientMessage({
      jsonrpc: "2.0",
      id: 3,
      method: "tools/call",
      params: { name: "guard_context_verify", arguments: {} },
    }) as { params: { name: string } };
    expect(call.params.name).toBe("contexttrim_verify");
  });

  test("passes unrelated protocol messages through", () => {
    const initialize = { jsonrpc: "2.0", id: 1, method: "initialize", params: {} };
    expect(rewriteClientMessage(initialize)).toBe(initialize);
  });
});
