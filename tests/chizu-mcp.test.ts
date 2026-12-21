import { afterEach, describe, expect, test } from "bun:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { createServer, type Server, type Socket } from "node:net";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { BridgeRequest, BridgeResponse } from "../src/chizu/protocol";

const servers: Server[] = [];
const sockets: Socket[] = [];

function parseText<T>(result: Awaited<ReturnType<Client["callTool"]>>): T {
  const content = "content" in result ? result.content[0] : undefined;
  if (!content || content.type !== "text") throw new Error("Expected text MCP response");
  return JSON.parse(content.text) as T;
}

async function startBridge(token: string, workspaceRoot: string, methods: string[]): Promise<number> {
  const server = createServer((socket) => {
    sockets.push(socket);
    let buffer = "";
    socket.setEncoding("utf8");
    socket.on("data", (chunk: string) => {
      buffer += chunk;
      let newline = buffer.indexOf("\n");
      while (newline >= 0) {
        const raw = buffer.slice(0, newline).trim();
        buffer = buffer.slice(newline + 1);
        if (raw) {
          const request = JSON.parse(raw) as BridgeRequest;
          methods.push(request.method);
          expect(request.token).toBe(token);
          expect(request.workspaceRoot).toBe(workspaceRoot);
          const values: Record<BridgeRequest["method"], unknown> = {
            get_project_tree: { tree: ".\n└─ src/", fileCount: 1 },
            get_symbol_tree: { symbols: [{ name: "main" }] },
            read_file_range: { content: "export function main() {}", startLine: 0, endLine: 0 },
            find_symbol_callers: { target: { symbolName: "main" }, callers: [] },
            analyze_diff_impact: { status: "ready", changes: [] },
            check_architecture_health: { cycles: [], layerViolations: [], rankings: [] },
            get_symbol_type_context: { symbolName: "main", signature: "function main()", definitions: [] },
            replace_symbol_body: { applied: false, preview: "replacement" },
            rename_symbol_safely: { applied: false, status: "preview", files: [] },
            get_diagnostics: { diagnostics: [] },
          };
          const response: BridgeResponse = { id: request.id, ok: true, result: values[request.method] };
          socket.write(`${JSON.stringify(response)}\n`);
        }
        newline = buffer.indexOf("\n");
      }
    });
  });
  servers.push(server);
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolve());
  });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Bridge did not expose a port");
  return address.port;
}

afterEach(async () => {
  for (const socket of sockets.splice(0)) socket.destroy();
  await Promise.all(servers.splice(0).map((server) => new Promise<void>((resolve) => server.close(() => resolve()))));
});

describe("Chizu MCP stdio server", () => {
  test("registers read-only map, symbol, range, and caller tools", async () => {
    const token = "integration-token";
    const workspaceRoot = join(import.meta.dir, "..");
    const methods: string[] = [];
    const port = await startBridge(token, workspaceRoot, methods);
    const serverPath = join(import.meta.dir, "..", "extensions", "chizu", "dist", "mcp-server.js");
    const transport = new StdioClientTransport({
      command: "bun",
      args: [serverPath, "--workspace", workspaceRoot],
      env: {
        ...process.env,
        CHIZU_BRIDGE_HOST: "127.0.0.1",
        CHIZU_BRIDGE_PORT: String(port),
        CHIZU_BRIDGE_TOKEN: token,
      } as Record<string, string>,
      cwd: workspaceRoot,
      stderr: "pipe",
    });
    const client = new Client({ name: "chizu-test", version: "1.0.0" });

    try {
      await client.connect(transport);
      const manifest = JSON.parse(readFileSync(join(import.meta.dir, "..", "extensions", "chizu", "package.json"), "utf8"));
      expect(manifest.version).toMatch(/^\d+\.\d+\.\d+$/);
      expect(readFileSync(join(import.meta.dir, "..", "src", "chizu", "extension.ts"), "utf8")).toContain("context.extension.packageJSON.version");
      expect(readFileSync(join(import.meta.dir, "..", "src", "chizu", "server.ts"), "utf8")).toContain(`version: "${manifest.version}"`);
      const tools = await client.listTools();
      expect(tools.tools.map((tool) => tool.name).sort()).toEqual([
        "chizu_analyze_diff_impact",
        "chizu_check_architecture_health",
        "chizu_find_symbol_callers",
        "chizu_get_project_tree",
        "chizu_get_symbol_tree",
        "chizu_get_symbol_type_context",
        "chizu_read_file_range",
        "chizu_rename_symbol_safely",
        "chizu_replace_symbol_body",
      ]);
      const resources = await client.listResourceTemplates();
      expect(resources.resourceTemplates.map((resource) => resource.uriTemplate).sort()).toEqual([
        "chizu://workspace/architecture",
        "chizu://workspace/diagnostics",
        "chizu://workspace/map",
      ]);
      const prompts = await client.listPrompts();
      expect(prompts.prompts.map((prompt) => prompt.name)).toEqual(["chizu-safe-change"]);

      expect(parseText<{ tree: string }>(await client.callTool({
        name: "chizu_get_project_tree",
        arguments: { maxDepth: 3, maxFiles: 100 },
      })).tree).toContain("src/");
      expect(parseText<{ symbols: Array<{ name: string }> }>(await client.callTool({
        name: "chizu_get_symbol_tree",
        arguments: { filePath: "src/main.ts" },
      })).symbols[0].name).toBe("main");
      expect(parseText<{ content: string }>(await client.callTool({
        name: "chizu_read_file_range",
        arguments: { filePath: "src/main.ts", startLine: 0, endLine: 0 },
      })).content).toContain("main");
      expect(parseText<{ callers: unknown[] }>(await client.callTool({
        name: "chizu_find_symbol_callers",
        arguments: { filePath: "src/main.ts", symbolName: "main", depth: 2, maxNodes: 20 },
      })).callers).toEqual([]);
      expect(parseText<{ status: string }>(await client.callTool({ name: "chizu_analyze_diff_impact", arguments: {} })).status).toBe("ready");
      expect(parseText<{ cycles: unknown[] }>(await client.callTool({ name: "chizu_check_architecture_health", arguments: {} })).cycles).toEqual([]);
      expect(parseText<{ definitions: unknown[] }>(await client.callTool({ name: "chizu_get_symbol_type_context", arguments: { filePath: "src/main.ts", symbolName: "main" } })).definitions).toEqual([]);
      expect(parseText<{ applied: boolean }>(await client.callTool({ name: "chizu_replace_symbol_body", arguments: { filePath: "src/main.ts", symbolName: "main", replacement: "function main() {}", apply: false } })).applied).toBe(false);
      expect(parseText<{ status: string }>(await client.callTool({ name: "chizu_rename_symbol_safely", arguments: { filePath: "src/main.ts", line: 0, character: 0, newName: "start", apply: false } })).status).toBe("preview");
      const resource = await client.readResource({ uri: "chizu://workspace/map" });
      await client.readResource({ uri: "chizu://workspace/architecture" });
      await client.readResource({ uri: "chizu://workspace/diagnostics" });
      const prompt = await client.getPrompt({ name: "chizu-safe-change", arguments: { goal: "Update one method" } });
      expect(prompt.messages[0].content).toMatchObject({ type: "text" });
      expect(resource.contents[0]).toHaveProperty("mimeType", "application/json");
      expect(methods).toContain("get_project_tree");
      expect(methods).toContain("get_symbol_tree");
      expect(methods).toContain("read_file_range");
      expect(methods).toContain("find_symbol_callers");
      expect(methods).toContain("analyze_diff_impact");
      expect(methods).toContain("check_architecture_health");
      expect(methods).toContain("get_symbol_type_context");
      expect(methods).toContain("replace_symbol_body");
      expect(methods).toContain("rename_symbol_safely");
      expect(methods).toContain("get_diagnostics");
    } finally {
      await client.close();
    }
  }, 30_000);
});
