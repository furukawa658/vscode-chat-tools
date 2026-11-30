import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const root = mkdtempSync(join(tmpdir(), "yubisashi-mcp-"));
let client: Client;

beforeAll(async () => {
  writeFileSync(join(root, "schema.ts"), "const amount = z.number().min(3).max(10);");
  writeFileSync(join(root, "schema.test.ts"), "it.each([[2], [3]])('edge', () => {});");
  const transport = new StdioClientTransport({ command: process.execPath, args: ["src/yubisashi/mcp-server.ts", "--workspace", root] });
  client = new Client({ name: "yubisashi-test", version: "1" });
  await client.connect(transport);
});

afterAll(async () => {
  await client.close();
  rmSync(root, { recursive: true, force: true });
});

describe("Yubisashi MCP", () => {
  test("3つのread-onlyツールを登録する", async () => {
    const result = await client.listTools();
    expect(result.tools.map((tool) => tool.name)).toEqual(expect.arrayContaining(["get_boundary_gaps", "verify_4tier_boundaries", "prune_redundant_tests"]));
  });

  test("未検証境界を返す", async () => {
    const result = await client.callTool({ name: "get_boundary_gaps", arguments: { maxResults: 10 } });
    expect(result.content[0]).toMatchObject({ type: "text" });
    expect(JSON.parse((result.content[0] as { text: string }).text).gaps.length).toBeGreaterThan(0);
  });

  test("範囲外のmaxResultsを入力検証で拒否する", async () => {
    const result = await client.callTool({ name: "get_boundary_gaps", arguments: { maxResults: 0 } });
    expect(result.isError).toBe(true);
  });
});
