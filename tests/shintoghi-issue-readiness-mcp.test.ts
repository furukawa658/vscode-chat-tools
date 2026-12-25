import { describe, expect, test } from "bun:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { join } from "node:path";
import { analyzeIssue } from "../src/shintoghi/issue-readiness/core";

const root = join(import.meta.dir, "..");

describe("Issue Readiness MCP", () => {
  test("exposes two read-only tools that return the core result", async () => {
    const client = new Client({ name: "test", version: "1.0.0" });
    await client.connect(new StdioClientTransport({
      command: "node",
      args: [join(root, "extensions", "shintoghi", "dist", "issue-readiness-mcp-server.js"), "--workspace", root],
    }));
    try {
      const { tools } = await client.listTools();
      expect(tools.map((tool) => tool.name)).toEqual(["issue_readiness_inspect", "issue_readiness_preview"]);
      expect(tools.every((tool) => tool.annotations?.readOnlyHint)).toBe(true);
      const call = async (name: string, args: Record<string, unknown>) => {
        const response = await client.callTool({ name, arguments: args });
        return JSON.parse((response.content as { text: string }[])[0].text);
      };
      const draft = { title: "変更", body: "## 目的\n一覧を速くする。" };
      expect(await call("issue_readiness_inspect", { ...draft, repoPath: "." })).toEqual(analyzeIssue({ ...draft, repositoryPath: "." }).result);
      const preview = await call("issue_readiness_preview", draft);
      expect(preview.fields.map((item: { field: string }) => item.field)).toContain("acceptance");
      expect(preview.diff.split("\n").every((line: string) => line.startsWith("+ "))).toBe(true);
      expect(JSON.stringify(preview)).not.toContain(root);
      const invalid = await client.callTool({ name: "issue_readiness_inspect", arguments: { ...draft, policy: { command: "x" } } });
      expect(invalid.isError).toBe(true);
      expect((await client.callTool({ name: "issue_readiness_inspect", arguments: { ...draft, repoPath: ".." } })).isError).toBe(true);
    } finally {
      await client.close();
    }
  });
});
