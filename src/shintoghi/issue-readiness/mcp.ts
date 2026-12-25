import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { realpathSync, statSync } from "node:fs";
import { resolve } from "node:path";
import { z } from "zod";
import { isInside } from "./body-file";
import { analyzeIssue } from "./core";
import { loadProjectPolicy } from "./policy";
import { MAX_BODY_BYTES, policySchema, type IssueReadinessPolicy } from "./types";

function argumentValue(name: string, fallback: string): string {
  const index = process.argv.indexOf(name);
  return index >= 0 && process.argv[index + 1] ? process.argv[index + 1] : fallback;
}

const workspaceRoot = argumentValue("--workspace", process.cwd());
const server = new McpServer({ name: "agent-guardians-issue-mcp", version: process.env.AGENT_GUARDIANS_VERSION ?? "2.2.0" });
const text = (value: unknown) => ({ content: [{ type: "text" as const, text: JSON.stringify(value) }] });
const inputSchema = {
  title: z.string().max(1_000),
  body: z.string().max(MAX_BODY_BYTES),
  repoPath: z.string().max(4_096).default(".").describe("Repository directory whose .agent-guardians.json policy applies."),
  policy: policySchema.optional(),
};

function analyze(input: { title: string; body: string; repoPath: string; policy?: IssueReadinessPolicy }) {
  const root = resolve(workspaceRoot, input.repoPath);
  if (!statSync(root, { throwIfNoEntry: false })?.isDirectory()) throw new Error("repoPath is not a directory.");
  if (!isInside(realpathSync.native(workspaceRoot), realpathSync.native(root))) throw new Error("repoPath is outside the workspace.");
  const project = loadProjectPolicy(root);
  const policy = { ...project.policy, ...input.policy };
  if (policy.enabled === false) return { disabled: true as const };
  const analysis = analyzeIssue({ title: input.title, body: input.body, repositoryPath: ".", policy });
  return { disabled: false as const, ...analysis, warning: project.warning };
}

server.registerTool("issue_readiness_inspect", {
  title: "Inspect an issue draft for implementation readiness",
  description: "Deterministically check a GitHub issue draft for missing acceptance evidence, scope, environments, compatibility decisions, and unresolved items. Returns findings and questions. Read-only: nothing is written or sent. A ready result is not proof of correctness; a human must approve.",
  inputSchema,
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
}, async (input) => {
  const analysis = analyze(input);
  if (analysis.disabled) return text({ disabled: true });
  return text({ ...analysis.result, ...(analysis.warning ? { policyWarning: analysis.warning } : {}) });
});

server.registerTool("issue_readiness_preview", {
  title: "Preview the sections an issue draft is missing",
  description: "Return the placeholder sections that would be appended to an issue draft, as a diff, without changing the original text. Placeholders must be filled by a human; do not invent facts. Read-only.",
  inputSchema,
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
}, async (input) => {
  const analysis = analyze(input);
  if (analysis.disabled) return text({ disabled: true });
  return text({
    level: analysis.result.level,
    fields: analysis.additions.map((addition) => ({ field: addition.field, heading: addition.heading })),
    diff: analysis.additions.flatMap((addition) => addition.content.trimEnd().split("\n").map((line) => `+ ${line}`)).join("\n"),
    ...(analysis.warning ? { policyWarning: analysis.warning } : {}),
  });
});

async function main(): Promise<void> {
  await server.connect(new StdioServerTransport());
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
