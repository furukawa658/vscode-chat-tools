import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { promisify } from "node:util";
const execFileAsync = promisify(execFile);

export interface MemoryResult {
  schemaVersion: number; operation: "status" | "trim"; scope: "currentWindow" | "all";
  processCount: number; successfulCount: number; deniedCount: number;
  beforeWorkingSetBytes: number; afterWorkingSetBytes: number; reclaimedBytes: number;
}
export function binaryFileName(platform = process.platform, arch = process.arch): string | undefined {
  if (platform !== "win32" || (arch !== "x64" && arch !== "arm64")) return undefined;
  return `mem-presser-win32-${arch}.exe`;
}
export function binaryPath(extensionRoot: string): string | undefined { const name = binaryFileName(); return name ? join(extensionRoot, "bin", name) : undefined; }
export function parseMemoryResult(stdout: string): MemoryResult {
  let value: unknown;
  try { value = JSON.parse(stdout.trim()); } catch { throw new Error("Mempressor returned invalid result JSON"); }
  if (!isRecord(value) || typeof value.schemaVersion !== "number") throw new Error("Mempressor returned invalid result JSON");
  if (value.schemaVersion !== 1) throw new Error(`Mempressor returned unsupported schema: ${String(value.schemaVersion)}`);
  const validOperation = value.operation === "status" || value.operation === "trim";
  const validScope = value.scope === "currentWindow" || value.scope === "all";
  const numbers = ["processCount", "successfulCount", "deniedCount", "beforeWorkingSetBytes", "afterWorkingSetBytes", "reclaimedBytes"];
  if (!validOperation || !validScope || numbers.some((key) => typeof value[key] !== "number" || !Number.isFinite(value[key]) || value[key] < 0)) throw new Error("Mempressor returned invalid result JSON");
  return value as unknown as MemoryResult;
}
function isRecord(value: unknown): value is Record<string, unknown> { return typeof value === "object" && value !== null && !Array.isArray(value); }
export async function runMemoryOperation(extensionRoot: string, operation: MemoryResult["operation"], scope: MemoryResult["scope"], timeoutMs = 5_000): Promise<MemoryResult> {
  const executable = binaryPath(extensionRoot);
  if (!executable || !existsSync(executable)) throw new Error("Mempressor's Windows native binary is missing. Reinstall the extension.");
  try { const { stdout } = await execFileAsync(executable, [operation, "--scope", scope], { windowsHide: true, timeout: timeoutMs, maxBuffer: 1024 * 1024 }); return parseMemoryResult(stdout); }
  catch (error) {
    const commandError = error as Error & { stderr?: string; killed?: boolean; signal?: string };
    if (commandError.killed || commandError.signal) throw new Error("Mempressor timed out while accessing VS Code processes.");
    throw new Error(commandError.stderr?.trim() || commandError.message);
  }
}

