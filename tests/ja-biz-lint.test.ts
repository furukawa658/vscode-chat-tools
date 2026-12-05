import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { binaryFileName, binaryPath, needsSelfRepair, parseLintReport, runJaBizLint, scalarColumnToUtf16 } from "../src/ja-biz-lint/runtime";

const report = {
  naturalness_score: 84,
  summary: {
    total_sentences: 3,
    total_tokens: 20,
    avg_sentence_chars: 40,
    sentence_length_cv: 0.3,
    formal_noun_ratio: 0.02,
    ending_entropy: 0.5,
    sahen_noun_ratio: 0.1,
    yules_k: 100,
    passive_ratio: 0.02,
  },
  diagnostics: [{ rule_id: "BIZ-01", severity: "warning" as const, line: 1, column: 1, length: 4, message: "長文", suggestion: "分割", excerpt: "文章" }],
};

describe("JA Biz Lint runtime contract", () => {
  test("platform binary names follow the release matrix", () => {
    expect(binaryFileName("win32", "x64")).toBe("ja-biz-lint-win32-x64.exe");
    expect(binaryFileName("linux", "arm64")).toBe("ja-biz-lint-linux-arm64");
    expect(binaryFileName("darwin", "x64")).toBe("ja-biz-lint-darwin-x64");
  });

  test("Rust Unicode-scalar columns become VS Code UTF-16 columns", () => {
    expect(scalarColumnToUtf16("😀文章です。", 1)).toBe(0);
    expect(scalarColumnToUtf16("😀文章です。", 2)).toBe(2);
    expect(scalarColumnToUtf16("😀文章です。", 3)).toBe(3);
  });

  test("JSON contract rejects incomplete reports", () => {
    expect(parseLintReport(JSON.stringify(report))).toEqual(report);
    expect(() => parseLintReport('{"naturalness_score":100}')).toThrow("invalid JSON report");
  });

  test("self-repair is required by score or warning", () => {
    expect(needsSelfRepair(report, 85)).toBe(true);
    expect(needsSelfRepair({ ...report, naturalness_score: 90, diagnostics: [] }, 85)).toBe(false);
  });

  test("oversized input is rejected before launching the binary", async () => {
    await expect(runJaBizLint("missing-binary", "a".repeat(800_001))).rejects.toThrow("input exceeds 800 KB");
  });

  test("the bundled native binary returns the shared report contract", async () => {
    const extensionRoot = join(import.meta.dir, "..", "extensions", "ja-biz-lint");
    const result = await runJaBizLint(binaryPath(extensionRoot), "顧客満足度の向上のための施策の実施を行います。\n");
    expect(result.naturalness_score).toBeGreaterThanOrEqual(0);
    expect(result.diagnostics.some((item) => item.rule_id === "BIZ-02")).toBe(true);
  });
});
