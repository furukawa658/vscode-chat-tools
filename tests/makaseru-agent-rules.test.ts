import { describe, expect, test } from "bun:test";
import {
  ORCHESTRATOR_AGENT_TEMPLATE,
  WORKER_AGENT_TEMPLATE,
  upsertMakaseruInstructions,
} from "../src/makaseru/agent-rules";

describe("Makaseru agent rule templates", () => {
  test("adds one marked policy section and updates it idempotently", () => {
    const existing = "# Project Rules\n\nKeep existing guidance.\n";
    const once = upsertMakaseruInstructions(existing, "Parent policy v1");
    const twice = upsertMakaseruInstructions(once, "Parent policy v2");

    expect(once).toContain("Keep existing guidance.");
    expect(once.match(/BEGIN MAKASERU MCP POLICY/g)).toHaveLength(1);
    expect(twice.match(/BEGIN MAKASERU MCP POLICY/g)).toHaveLength(1);
    expect(twice).toContain("Parent policy v2");
    expect(twice).not.toContain("Parent policy v1");
  });

  test("ships distinct read-only orchestrator and bounded worker templates", () => {
    expect(ORCHESTRATOR_AGENT_TEMPLATE).toContain("name: makaseru-orchestrator");
    expect(ORCHESTRATOR_AGENT_TEMPLATE).toContain("makaseru_dispatch_subtask");
    expect(ORCHESTRATOR_AGENT_TEMPLATE).toContain("makaseru_create_qualification_suite");
    expect(ORCHESTRATOR_AGENT_TEMPLATE).toContain("do not edit implementation files directly");
    expect(ORCHESTRATOR_AGENT_TEMPLATE).not.toContain("tools:");
    expect(WORKER_AGENT_TEMPLATE).toContain("name: makaseru-worker");
    expect(WORKER_AGENT_TEMPLATE).toContain("makaseru_accept_subtask");
    expect(WORKER_AGENT_TEMPLATE).not.toContain("tools:");
  });
});
