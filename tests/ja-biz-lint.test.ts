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

  test("the bundled native binary returns deterministic UTF-16 fixes", async () => {
    const extensionRoot = join(import.meta.dir, "..", "extensions", "ja-biz-lint");
    const result = await runJaBizLint(binaryPath(extensionRoot), "📝部長がおっしゃられる通りです。サーバーＡＰＩです。\n", {
      profile: "business",
      disabledRules: [],
      customDictionary: [],
    });
    const fix = result.diagnostics.find((item) => item.rule_id === "BIZ-07")?.fix;
    expect(fix?.start_column).toBe(5);
    expect(fix?.end_column).toBe(12);
    expect(fix?.replacement).toBe("おっしゃる");
    expect(result.diagnostics.some((item) => item.rule_id === "BIZ-11" && item.fix?.replacement === "API")).toBe(true);
  });

  test("disabled rules are passed to the bundled native binary", async () => {
    const extensionRoot = join(import.meta.dir, "..", "extensions", "ja-biz-lint");
    const result = await runJaBizLint(binaryPath(extensionRoot), "資料をご覧になられる通りです。\n", {
      profile: "technical",
      disabledRules: ["BIZ-07"],
      customDictionary: [],
    });
    expect(result.diagnostics.some((item) => item.rule_id === "BIZ-07")).toBe(false);
  });

  test("Marketplace metadata matches the enhanced extension", async () => {
    const extensionRoot = join(import.meta.dir, "..", "extensions", "ja-biz-lint");
    const manifest = await Bun.file(join(extensionRoot, "package.json")).json();
    expect(manifest.version).toBe("0.2.0");
    expect(manifest.keywords).toContain("quick-fix");
    expect(manifest.keywords).toContain("keigo");
    expect(manifest.contributes.commands.some((item: { command: string }) => item.command === "ja-biz-lint.fixAll")).toBe(true);
    expect((await Bun.file(join(extensionRoot, "icon.png")).exists())).toBe(true);
  });
});
