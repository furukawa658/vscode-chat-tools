import { readFile, stat } from "node:fs/promises";
import { isAbsolute, resolve } from "node:path";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { binaryPath, needsSelfRepair, runJaBizLint } from "./runtime";

const extensionRoot = resolve(__dirname, "..");
const executable = process.env.JA_BIZ_LINT_BIN || binaryPath(extensionRoot);
const server = new McpServer({ name: "ja-biz-lint-mcp", version: "0.1.0" });

server.registerTool("lint_business_japanese", {
  title: "Lint business Japanese",
  description: "Analyze Japanese business documents for long or uniform sentences, nominalization, ending repetition, abstract vocabulary, passive voice, and repeated vocabulary. Read-only.",
  inputSchema: {
    text: z.string().max(200_000).optional().describe("Japanese document text"),
    file_path: z.string().optional().describe("Absolute path to a UTF-8 Markdown or text file"),
    target_score: z.number().min(0).max(100).default(85),
  },
}, async (input) => {
  let text = input.text;
  if (!text && input.file_path) {
    if (!isAbsolute(input.file_path)) {
      return { isError: true, content: [{ type: "text", text: "file_path は絶対パスで指定してください。" }] };
    }
    const path = resolve(input.file_path);
    const metadata = await stat(path);
    if (!metadata.isFile() || metadata.size > 800_000) {
      return { isError: true, content: [{ type: "text", text: "file_path は800KB以下のファイルを指定してください。" }] };
    }
    text = await readFile(path, "utf8");
  }
  if (!text) return { isError: true, content: [{ type: "text", text: "text または file_path のどちらかを指定してください。" }] };
  if (Buffer.byteLength(text, "utf8") > 800_000) return { isError: true, content: [{ type: "text", text: "入力は800KB以下にしてください。" }] };
  const report = await runJaBizLint(executable, text);
  const repair = needsSelfRepair(report, input.target_score);
  return {
    content: [{ type: "text", text: JSON.stringify({
      status: repair ? "NEEDS_REPAIR" : "PASS",
      needs_self_repair: repair,
      target_score: input.target_score,
      ...report,
      agent_instruction: repair
        ? "warningまたは目標スコア未達の診断を優先し、suggestionとexcerptを使ってリライト後に再度解析してください。"
        : "目標スコアとwarning条件を満たしています。",
    }, null, 2) }],
  };
});

async function main(): Promise<void> {
  await server.connect(new StdioServerTransport());
}

void main().catch((error: unknown) => {
  console.error("JA Biz Lint MCP failed", error);
  process.exitCode = 1;
});
