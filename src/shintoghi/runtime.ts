import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { promisify } from "node:util";
import { join } from "node:path";

const execFileAsync = promisify(execFile);

export interface RustVerdict {
  verdict: "normal" | "outlier" | "insufficient-data";
  action: "PROCEED" | "READ_REFERENCE_AND_ALIGN" | "ABSTAIN";
  file: string;
  reference: string | null;
  reference_count: number;
  residual: number;
  threshold: number;
  p_value: number;
  alpha: number;
  content_hash: string;
  loop_guard: string;
}

export function binaryFileName(platform = process.platform, arch = process.arch): string {
  const suffix = platform === "win32" ? ".exe" : "";
  const platformName = platform === "win32" ? "win32" : platform === "darwin" ? "darwin" : "linux";
  return `shintoghi-${platformName}-${arch}${suffix}`;
}

export function binaryPath(extensionRoot: string): string {
  return join(extensionRoot, "bin", binaryFileName());
}

function parseVerdict(stdout: string): RustVerdict {
  const lines = stdout.trim().split(/\r?\n/);
  const value = JSON.parse(lines.at(-1) ?? "{}") as RustVerdict;
  if (!value.verdict || !value.action || typeof value.residual !== "number") {
    throw new Error("Code Guard returned an invalid verdict JSON");
  }
  return value;
}

export async function runVerdict(extensionRoot: string, options: {
  file: string;
  minReferenceFiles: number;
  alpha: number;
  rank: number;
  maxReferenceFiles: number;
  maxFileBytes: number;
  statePath?: string;
}): Promise<RustVerdict> {
  const executable = binaryPath(extensionRoot);
  if (!existsSync(executable)) {
    throw new Error(`Code Guard native binary is missing: ${executable}`);
  }
  const args = [
    "check-file",
    options.file,
    "--min-reference-files", String(options.minReferenceFiles),
    "--max-reference-files", String(options.maxReferenceFiles),
    "--max-file-bytes", String(options.maxFileBytes),
    "--rank", String(options.rank),
    "--alpha", String(options.alpha),
  ];
  if (options.statePath) args.push("--state", options.statePath);
  try {
    const { stdout } = await execFileAsync(executable, args, { windowsHide: true, maxBuffer: 4 * 1024 * 1024 });
    return parseVerdict(stdout);
  } catch (error) {
    const commandError = error as Error & { stdout?: string; stderr?: string; code?: number };
    if (commandError.stdout && (commandError.code === 2 || commandError.code === 1)) {
      return parseVerdict(commandError.stdout);
    }
    throw new Error(commandError.stderr?.trim() || commandError.message);
  }
}
