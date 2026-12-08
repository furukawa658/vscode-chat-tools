import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const root = mkdtempSync(join(tmpdir(), "kagi-mcp-"));
const vaultKey = Buffer.alloc(32, 13).toString("base64");
const testOpenAiKey = ["sk-proj-", "a".repeat(32)].join("");
let client: Client;

beforeAll(async () => {
  writeFileSync(join(root, "app.env"), `OPENAI_API_KEY=${testOpenAiKey}\n`);
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: ["src/kagi/mcp-server.ts", "--workspace", root],
    env: {
      KAGI_VAULT_KEY: vaultKey,
      KAGI_ALLOW_COMMAND_EXECUTION: "0",
    },
  });
  client = new Client({ name: "kagi-test", version: "1" });
  await client.connect(transport);
});

afterAll(async () => {
  await client.close();
  rmSync(root, { recursive: true, force: true });
});

describe("Kagi MCP", () => {
  test("registers four guarded tools", async () => {
    const result = await client.listTools();
    expect(result.tools.map((tool) => tool.name)).toEqual(expect.arrayContaining([
      "kagi_read_file",
      "kagi_write_file",
      "kagi_exec_command",
      "kagi_audit_workspace",
    ]));
  });

  test("returns sealed file content and rejects traversal", async () => {
    const result = await client.callTool({ name: "kagi_read_file", arguments: { path: "app.env" } });
    const value = JSON.parse((result.content[0] as { text: string }).text);
    expect(value.content).toContain("{{KAGI:OPENAI_KEY:01}}");
    expect(value.content).not.toContain("sk-proj-");

    const traversal = await client.callTool({ name: "kagi_read_file", arguments: { path: "../app.env" } });
    expect(traversal.isError).toBe(true);
  });

  test("returns audit metadata without sensitive values", async () => {
    const result = await client.callTool({ name: "kagi_audit_workspace", arguments: { targetDir: "." } });
    const text = (result.content[0] as { text: string }).text;
    expect(text).toContain("app.env");
    expect(text).not.toContain("sk-proj-");
  });

  test("blocks disabled command execution", async () => {
    const result = await client.callTool({
      name: "kagi_exec_command",
      arguments: {
        executable: process.execPath,
        args: ["-e", "console.log('no')"],
        confirmed: true,
      },
    });
    expect(result.isError).toBe(true);
  });
});
