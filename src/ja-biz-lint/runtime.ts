import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";

export interface MetricsSummary {
  total_sentences: number;
  total_tokens: number;
  avg_sentence_chars: number;
  sentence_length_cv: number;
  formal_noun_ratio: number;
  ending_entropy: number;
  sahen_noun_ratio: number;
  yules_k: number;
  passive_ratio: number;
}

export type LintProfile = "business" | "technical" | "casual";

export interface LintOptions {
  profile: LintProfile;
  disabledRules: string[];
  customDictionary: string[];
}

export interface TextFix {
  line: number;
  start_column: number;
  end_column: number;
  replacement: string;
  label: string;
}

export interface DiagnosticItem {
  rule_id: string;
  severity: "warning" | "info";
  line: number;
  column: number;
  length: number;
  message: string;
  suggestion: string;
  excerpt: string;
  fix?: TextFix;
}

export interface LintReport {
  naturalness_score: number;
  summary: MetricsSummary;
  diagnostics: DiagnosticItem[];
}

export function binaryFileName(platform = process.platform, arch = process.arch): string {
  const platformName = platform === "win32" ? "win32" : platform === "darwin" ? "darwin" : "linux";
  const suffix = platform === "win32" ? ".exe" : "";
  return `ja-biz-lint-${platformName}-${arch}${suffix}`;
}

export function binaryPath(extensionRoot: string): string {
  return join(extensionRoot, "bin", binaryFileName());
}

export function scalarColumnToUtf16(line: string, scalarColumn: number): number {
  return [...line.slice(0)].slice(0, Math.max(0, scalarColumn - 1)).join("").length;
}

export function needsSelfRepair(report: LintReport, targetScore: number): boolean {
  return report.naturalness_score < targetScore || report.diagnostics.some((item) => item.severity === "warning");
}

export function parseLintReport(output: string): LintReport {
  const parsed = JSON.parse(output) as Partial<LintReport>;
  const summary = parsed.summary;
  if (
    typeof parsed.naturalness_score !== "number"
    || !summary
    || typeof summary.total_sentences !== "number"
    || typeof summary.total_tokens !== "number"
    || !Array.isArray(parsed.diagnostics)
  ) throw new Error("ja-biz-lint returned an invalid JSON report");
  return parsed as LintReport;
}

export async function runJaBizLint(
  executable: string,
  text: string,
  options: LintOptions = { profile: "business", disabledRules: [], customDictionary: [] },
): Promise<LintReport> {
  if (Buffer.byteLength(text, "utf8") > 800_000) throw new Error("ja-biz-lint input exceeds 800 KB");
  if (!existsSync(executable)) throw new Error(`ja-biz-lint native binary is missing: ${executable}`);
  const args = ["--profile", options.profile];
  if (options.disabledRules.length > 0) args.push("--disabled-rules", options.disabledRules.join(","));
  if (options.customDictionary.length > 0) args.push("--custom-dictionary", options.customDictionary.join(","));
  return new Promise((resolve, reject) => {
    const child = spawn(executable, args, { stdio: ["pipe", "pipe", "pipe"], windowsHide: true });
    let stdout = "";
    let stderr = "";
    let stdoutBytes = 0;
    let settled = false;
    const fail = (error: Error) => {
      if (settled) return;
      settled = true;
      reject(error);
    };
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => {
      stdoutBytes += Buffer.byteLength(chunk);
      if (stdoutBytes > 4 * 1024 * 1024) {
        child.kill();
        fail(new Error("ja-biz-lint output exceeded 4 MB"));
        return;
      }
      stdout += chunk;
    });
    child.stderr.on("data", (chunk: string) => { stderr += chunk; });
    child.stdin.on("error", (error) => fail(new Error(`ja-biz-lint stdin failed: ${error.message}`)));
    const timeout = setTimeout(() => {
      child.kill();
      fail(new Error("ja-biz-lint timed out after 15 seconds"));
    }, 15_000);
    child.on("error", (error) => {
      clearTimeout(timeout);
      fail(new Error(`ja-biz-lint failed to start: ${error.message}`));
    });
    child.on("close", (code) => {
      clearTimeout(timeout);
      if (settled) return;
      if (code !== 0) {
        fail(new Error(`ja-biz-lint exited with code ${code}: ${stderr.trim()}`));
        return;
      }
      try {
        const report = parseLintReport(stdout);
        settled = true;
        resolve(report);
      } catch (error) {
        fail(error instanceof Error ? error : new Error(String(error)));
      }
    });
    child.stdin.end(text, "utf8");
  });
}
