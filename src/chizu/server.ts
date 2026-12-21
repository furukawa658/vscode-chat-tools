import { McpServer, ResourceTemplate } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { BridgeClient } from "./bridge-client";

function argumentValue(name: string, fallback?: string): string {
  const index = process.argv.indexOf(name);
  const value = index >= 0 ? process.argv[index + 1] : undefined;
  if (value) return value;
  if (fallback !== undefined) return fallback;
  throw new Error(`Missing required argument: ${name}`);
}

const workspaceRoot = argumentValue("--workspace", process.cwd());
const bridgeHost = process.env.CHIZU_BRIDGE_HOST ?? "127.0.0.1";
const bridgePortValue = process.env.CHIZU_BRIDGE_PORT;
if (!bridgePortValue) throw new Error("CHIZU_BRIDGE_PORT is required");
const bridgePort = Number(bridgePortValue);
const bridgeToken = process.env.CHIZU_BRIDGE_TOKEN;
if (!Number.isInteger(bridgePort) || bridgePort <= 0 || bridgePort > 65_535) {
  throw new Error("CHIZU_BRIDGE_PORT is invalid");
}
if (!bridgeToken) throw new Error("CHIZU_BRIDGE_TOKEN is required");

const bridge = new BridgeClient(bridgeHost, bridgePort, bridgeToken, workspaceRoot);
const server = new McpServer({ name: "chizu-mcp", version: "0.2.0" });
const text = (value: unknown) => ({
  content: [{ type: "text" as const, text: JSON.stringify(value, null, 2) }],
});

server.registerTool("chizu_get_project_tree", {
  title: "Read compact workspace map",
  description: "Return a compact file tree from the active VS Code workspace. Use before reading full files so you can choose the smallest relevant file set.",
  inputSchema: {
    subDir: z.string().max(2_000).optional(),
    includeSymbols: z.boolean().default(true),
    symbolDepth: z.union([z.literal(1), z.literal(2)]).default(2),
    maxDepth: z.number().int().min(1).max(12).default(6),
    maxFiles: z.number().int().min(1).max(10_000).default(2_000),
  },
}, async (input) => text(await bridge.request("get_project_tree", input)));

server.registerTool("chizu_get_symbol_tree", {
  title: "Read document symbol tree",
  description: "Return classes, functions, methods, signatures, and zero-based line ranges from VS Code language providers. Use the returned range with chizu_read_file_range.",
  inputSchema: {
    filePath: z.string().min(1).max(2_000),
  },
}, async (input) => text(await bridge.request("get_symbol_tree", input)));

server.registerTool("chizu_read_file_range", {
  title: "Read a bounded source range",
  description: "Read at most 400 lines from a workspace file. Use zero-based startLine and inclusive endLine values from a symbol tree.",
  inputSchema: {
    filePath: z.string().min(1).max(2_000),
    startLine: z.number().int().min(0).max(1_000_000),
    endLine: z.number().int().min(0).max(1_000_000),
  },
}, async (input) => text(await bridge.request("read_file_range", input)));

server.registerTool("chizu_find_symbol_callers", {
  title: "Trace symbol callers",
  description: "Use VS Code reference providers to build a bounded caller tree for one symbol. The tool reports whether language-service results were partial or unavailable.",
  inputSchema: {
    filePath: z.string().min(1).max(2_000),
    symbolName: z.string().min(1).max(500),
    depth: z.number().int().min(1).max(5).default(2),
    maxNodes: z.number().int().min(1).max(200).default(80),
  },
}, async (input) => text(await bridge.request("find_symbol_callers", input)));

server.registerTool("chizu_get_symbol_type_context", {
  title: "Read symbol type definitions",
  description: "Resolve type names in a symbol signature through VS Code type definition providers and attach bounded definition ranges.",
  inputSchema: { filePath: z.string().min(1).max(2_000), symbolName: z.string().min(1).max(500) },
}, async (input) => text(await bridge.request("get_symbol_type_context", input)));

server.registerTool("chizu_replace_symbol_body", {
  title: "Preview or validate a symbol replacement",
  description: "Replace one complete Tree-sitter symbol range. Defaults to preview. Applying requires chizu.allowEdits and rolls back when syntax or new error diagnostics fail.",
  inputSchema: { filePath: z.string().min(1).max(2_000), symbolName: z.string().min(1).max(500), replacement: z.string().min(1).max(200_000), apply: z.boolean().default(false) },
}, async (input) => text(await bridge.request("replace_symbol_body", input)));

server.registerTool("chizu_rename_symbol_safely", {
  title: "Preview or validate a project rename",
  description: "Use VS Code's rename provider across the workspace. Defaults to preview. Applying requires chizu.allowEdits and rolls back on new error diagnostics.",
  inputSchema: { filePath: z.string().min(1).max(2_000), line: z.number().int().min(0), character: z.number().int().min(0), newName: z.string().min(1).max(500), apply: z.boolean().default(false) },
}, async (input) => text(await bridge.request("rename_symbol_safely", input)));

server.registerTool("chizu_analyze_diff_impact", {
  title: "Analyze Git diff impact",
  description: "Map git diff hunks to changed AST symbols and trace each symbol's callers through VS Code reference providers.",
  inputSchema: {
    depth: z.number().int().min(1).max(5).default(2),
    maxNodes: z.number().int().min(1).max(200).default(80),
  },
}, async (input) => text(await bridge.request("analyze_diff_impact", input)));

server.registerTool("chizu_check_architecture_health", {
  title: "Check dependency architecture",
  description: "Build import edges, rank files, detect Tarjan strongly connected cycles, and evaluate forbidden layer dependencies.",
  inputSchema: {
    layerRules: z.array(z.object({ from: z.string().min(1), disallowTo: z.array(z.string().min(1)) })).max(50).default([]),
  },
}, async (input) => text(await bridge.request("check_architecture_health", input)));

server.registerResource(
  "chizu-workspace-map",
  new ResourceTemplate("chizu://workspace/map", { list: undefined }),
  { title: "RepoMap MCP workspace map", description: "A compact depth-limited map of the active VS Code workspace.", mimeType: "application/json" },
  async (uri) => ({ contents: [{ uri: uri.toString(), mimeType: "application/json", text: JSON.stringify(await bridge.request("get_project_tree", { maxDepth: 6, maxFiles: 2_000, includeSymbols: true, symbolDepth: 2 }), null, 2) }] }),
);

server.registerResource(
  "chizu-architecture",
  new ResourceTemplate("chizu://workspace/architecture", { list: undefined }),
  { title: "RepoMap MCP architecture health", description: "Dependency rankings, cycles, and optional layer violations.", mimeType: "application/json" },
  async (uri) => ({ contents: [{ uri: uri.toString(), mimeType: "application/json", text: JSON.stringify(await bridge.request("check_architecture_health", { layerRules: [] }), null, 2) }] }),
);

server.registerResource(
  "chizu-diagnostics",
  new ResourceTemplate("chizu://workspace/diagnostics", { list: undefined }),
  { title: "RepoMap MCP active diagnostics", description: "Current VS Code diagnostics for open workspace documents.", mimeType: "application/json" },
  async (uri) => ({ contents: [{ uri: uri.toString(), mimeType: "application/json", text: JSON.stringify(await bridge.request("get_diagnostics", {}), null, 2) }] }),
);

server.registerPrompt("chizu-safe-change", {
  title: "RepoMap MCP safe code change workflow",
  description: "Read the map, trace impact, preview a bounded edit, then verify syntax and diagnostics.",
  argsSchema: { goal: z.string().min(1).describe("The user-visible coding goal") },
}, async ({ goal }) => ({ messages: [{ role: "user", content: { type: "text", text: [
  `Goal: ${goal}`,
  "Use RepoMap MCP tools in this order:",
  "1. Read chizu://workspace/map or call chizu_get_project_tree.",
  "2. Call chizu_get_symbol_tree and chizu_read_file_range for the smallest relevant ranges.",
  "3. Call chizu_find_symbol_callers and chizu_analyze_diff_impact before editing shared symbols.",
  "4. Preview chizu_replace_symbol_body or chizu_rename_symbol_safely with apply=false.",
  "5. Apply only after review; inspect returned syntax and diagnostics, and stop on rollback.",
].join("\n") } }] }));

async function main(): Promise<void> {
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

void main().catch((error: unknown) => {
  bridge.close();
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
});
