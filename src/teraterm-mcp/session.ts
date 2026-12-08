import { execFile, spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildTtl, redact, sessionStatus, SessionSpec, SessionStatus } from "./ttl";

const MAX_LOG_CHARS = 20_000;

export function findTtpmacro(): string {
  const candidates = [
    process.env.TERATERM_MCP_TTPMACRO,
    join(process.env.ProgramFiles ?? "C:\\Program Files", "teraterm5", "ttpmacro.exe"),
    join(process.env.ProgramFiles ?? "C:\\Program Files", "teraterm", "ttpmacro.exe"),
    join(process.env["ProgramFiles(x86)"] ?? "C:\\Program Files (x86)", "teraterm", "ttpmacro.exe"),
    join(process.env.LOCALAPPDATA ?? "", "Programs", "teraterm5", "ttpmacro.exe"),
  ].filter((value): value is string => !!value);
  const found = candidates.find((path) => existsSync(path));
  if (!found) throw new Error("ttpmacro.exe was not found. Install Tera Term or set the teraterm-mcp.ttpmacroPath setting.");
  return found;
}

export interface SessionResult { status: SessionStatus; log: string; truncated: boolean }

function killTree(pid: number | undefined): void {
  if (!pid) return;
  execFile("taskkill.exe", ["/PID", String(pid), "/T", "/F"], { windowsHide: true }, () => undefined);
}

export async function runSession(spec: Omit<SessionSpec, "logPath">, hardTimeoutMs: number, ttpmacroPath?: string): Promise<SessionResult> {
  const dir = await mkdtemp(join(tmpdir(), "teraterm-mcp-"));
  const logPath = join(dir, "session.log");
  const ttlPath = join(dir, "session.ttl");
  const secrets = spec.password ? [spec.password] : [];
  try {
    // UTF-8 with BOM keeps Japanese text intact on Tera Term 5.
    await writeFile(ttlPath, "\ufeff" + buildTtl({ ...spec, logPath }), "utf8");
    const ttpmacro = ttpmacroPath ?? findTtpmacro();
    await new Promise<void>((resolve, reject) => {
      const child = spawn(ttpmacro, [ttlPath], { windowsHide: true, stdio: "ignore" });
      const timer = setTimeout(() => { killTree(child.pid); }, hardTimeoutMs);
      child.on("error", (error) => { clearTimeout(timer); reject(error); });
      child.on("exit", () => { clearTimeout(timer); resolve(); });
    });
    const raw = existsSync(logPath) ? await readFile(logPath, "utf8") : "";
    const cleaned = redact(raw, secrets);
    const truncated = cleaned.length > MAX_LOG_CHARS;
    return { status: sessionStatus(raw), log: truncated ? cleaned.slice(-MAX_LOG_CHARS) : cleaned, truncated };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
