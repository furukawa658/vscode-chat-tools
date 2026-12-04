import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { boundaryGaps, pruningSuggestions, verifyFourTier } from "./workspace";

function argumentValue(name: string, fallback: string): string {
  const index = process.argv.indexOf(name);
  return index >= 0 && process.argv[index + 1] ? process.argv[index + 1] : fallback;
}

const workspaceRoot = argumentValue("--workspace", process.cwd());
const server = new McpServer({ name: "yubisashi-mcp", version: "0.2.11" });
const text = (value: unknown) => ({ content: [{ type: "text" as const, text: JSON.stringify(value) }] });

server.registerTool("get_boundary_gaps", {
  title: "Read uncovered TypeScript and Zod boundaries",
  description: "Scan workspace TypeScript and Zod boundaries, compare exact candidate values with existing Vitest/Jest tests, and return uncovered gaps only. Read-only.",
  inputSchema: { maxResults: z.number().int().min(1).max(500).default(100) },
}, async (input) => text({ workspaceRoot, gaps: boundaryGaps(workspaceRoot, input.maxResults) }));

server.registerTool("verify_4tier_boundaries", {
  title: "Verify cross-layer contract boundaries",
  description: "Read TypeScript/Zod, OpenAPI, C#/FluentValidation/EF Core, and SQL/EF migration files and report exact normalized domain-key drift. Read-only.",
  inputSchema: {},
}, async () => text({ workspaceRoot, drifts: verifyFourTier(workspaceRoot) }));

server.registerTool("prune_redundant_tests", {
  title: "Report redundant test candidates",
  description: "Report duplicate inputs, tautologies, and non-boundary bloat from Vitest/Jest tests. This tool never edits or deletes files.",
  inputSchema: { maxResults: z.number().int().min(1).max(500).default(100) },
}, async (input) => text({ workspaceRoot, suggestions: pruningSuggestions(workspaceRoot, input.maxResults) }));

async function main(): Promise<void> {
  await server.connect(new StdioServerTransport());
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
