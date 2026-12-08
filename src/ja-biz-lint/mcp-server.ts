import { readFile, stat } from "node:fs/promises";
import { isAbsolute, resolve } from "node:path";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { binaryPath, needsSelfRepair, runJaBizLint, type LintOptions, type LintProfile } from "./runtime";

const extensionRoot = resolve(__dirname, "..");
const executable = process.env.JA_BIZ_LINT_BIN || binaryPath(extensionRoot);
const server = new McpServer({ name: "ja-biz-lint-mcp", version: "0.2.0" });
const defaultProfile: LintProfile = process.env.JA_BIZ_LINT_PROFILE === "technical"
  ? "technical"
  : process.env.JA_BIZ_LINT_PROFILE === "casual"
    ? "casual"
    : "business";
const defaultDisabledRules = parseList(process.env.JA_BIZ_LINT_DISABLED_RULES);
const defaultCustomDictionary = parseList(process.env.JA_BIZ_LINT_CUSTOM_DICTIONARY);
const defaultTargetScore = Number(process.env.JA_BIZ_LINT_TARGET_SCORE ?? "80");

function parseList(value: string | undefined): string[] {
  return (value ?? "").split(",").map((item) => item.trim()).filter(Boolean);
}

server.registerTool("lint_business_japanese", {
  title: "Lint business Japanese",
  description: "Analyze Japanese business documents with BIZ-01 through BIZ-11 and return line diagnostics plus deterministic text fixes for agent self-repair. Read-only.",
  inputSchema: {
    text: z.string().max(200_000).optional().describe("Japanese document text"),
    file_path: z.string().optional().describe("Absolute path to a UTF-8 Markdown or text file"),
    target_score: z.number().min(0).max(100).optional().describe("Target score, overriding the workspace setting"),
    profile: z.enum(["business", "technical", "casual"]).optional().describe("Document profile"),
    disabled_rules: z.array(z.string()).optional().describe("Additional rule IDs to skip"),
    custom_dictionary: z.array(z.string()).optional().describe("Additional terms excluded from density warnings"),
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
  const targetScore = input.target_score ?? defaultTargetScore;
  const options: LintOptions = {
    profile: input.profile ?? defaultProfile,
    disabledRules: [...new Set([...defaultDisabledRules, ...(input.disabled_rules ?? [])])],
    customDictionary: [...new Set([...defaultCustomDictionary, ...(input.custom_dictionary ?? [])])],
  };
  const report = await runJaBizLint(executable, text, options);
  const repair = needsSelfRepair(report, targetScore);
  const autoFixableCount = report.diagnostics.filter((diagnostic) => diagnostic.fix).length;
  return {
    content: [{ type: "text", text: JSON.stringify({
      status: repair ? "NEEDS_REPAIR" : "PASS",
      needs_self_repair: repair,
      target_score: targetScore,
      profile: options.profile,
      auto_fixable_count: autoFixableCount,
      ...report,
      agent_instruction: repair
        ? autoFixableCount > 0
          ? `まず${autoFixableCount}件のfixを後方位置から適用し、残るwarningをsuggestionとexcerptを使ってリライト後に再解析してください。`
          : "warningまたは目標スコア未達の診断を優先し、suggestionとexcerptを使ってリライト後に再度解析してください。"
        : "目標スコアとwarning条件を満たしています。スコアは人間による執筆の証明ではありません。",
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
