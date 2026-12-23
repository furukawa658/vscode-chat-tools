import { spawn } from "node:child_process";
import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, renameSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { resolveWorkspacePath } from "./paths";
import { auditText, sealText, unsealText } from "./scanner";
import { SecretGuardVault } from "./vault";

const MAX_FILE_BYTES = 2_000_000;
const MAX_OUTPUT_BYTES = 256_000;
const DEFAULT_MAX_AUDIT_FILES = 2_000;
const IGNORED_DIRECTORIES = new Set([".git", ".vscode", "node_modules", "out", "dist", "bin", "obj", "coverage"]);

export interface SecretGuardWorkspaceOptions {
  commandExecutionEnabled?: boolean;
  commandAllowlist?: string[];
  commandTimeoutMs?: number;
  maxAuditFiles?: number;
}

export interface SecretGuardExecInput {
  executable: string;
  args?: string[];
  cwd?: string;
  timeoutMs?: number;
  confirmed: boolean;
}

export interface SecretGuardAuditFinding {
  path: string;
  secretCount: number;
  types: string[];
}

export interface SecretGuardCommandResult {
  exitCode: number;
  timedOut: boolean;
  stdout: string;
  stderr: string;
}

function normalizeExecutable(value: string): string {
  const normalized = value.trim();
  return process.platform === "win32" ? normalized.toLowerCase() : normalized;
}

function isReservedVaultPath(workspaceRoot: string, target: string): boolean {
  return target === resolveWorkspacePath(workspaceRoot, ".vscode/agent-guardians.secret.enc") || target.endsWith(".vscode/agent-guardians.secret.enc");
}

function readUtf8File(target: string): string {
  const size = statSync(target).size;
  if (size > MAX_FILE_BYTES) throw new Error(`Secret Guard refused a file larger than ${MAX_FILE_BYTES} bytes.`);
  const buffer = readFileSync(target);
  if (buffer.includes(0)) throw new Error("Secret Guard only supports UTF-8 text files; binary files are blocked.");
  return buffer.toString("utf8");
}

function normalizeRelativePath(workspaceRoot: string, target: string): string {
  return relative(workspaceRoot, target).split("\\").join("/");
}

export function auditWorkspaceFiles(
  workspaceRoot: string,
  targetDir = ".",
  maxFiles = DEFAULT_MAX_AUDIT_FILES,
): { totalFilesWithSecrets: number; findings: SecretGuardAuditFinding[] } {
  const target = resolveWorkspacePath(workspaceRoot, targetDir);
  const findings: SecretGuardAuditFinding[] = [];
  let visited = 0;
  const limit = Math.min(Math.max(maxFiles, 1), 20_000);

  const visit = (entryPath: string): void => {
    if (visited >= limit) return;
    const stat = lstatSync(entryPath);
    if (stat.isSymbolicLink()) return;
    if (stat.isDirectory()) {
      for (const entry of readdirSync(entryPath, { withFileTypes: true })) {
        if (entry.isSymbolicLink()) continue;
        if (entry.isDirectory() && IGNORED_DIRECTORIES.has(entry.name)) continue;
        visit(join(entryPath, entry.name));
        if (visited >= limit) return;
      }
      return;
    }
    if (!stat.isFile() || stat.size > MAX_FILE_BYTES) return;
    visited += 1;
    try {
      const audit = auditText(readUtf8File(entryPath), workspaceRoot);
      if (audit.count > 0) {
        findings.push({
          path: normalizeRelativePath(workspaceRoot, entryPath),
          secretCount: audit.count,
          types: audit.types,
        });
      }
    } catch (error) {
      if (!(error instanceof Error) || !error.message.includes("binary files")) throw error;
    }
  };

  visit(target);
  return { totalFilesWithSecrets: findings.length, findings };
}

export class SecretGuardWorkspace {
  private readonly vault: SecretGuardVault;
  private readonly commandAllowlist: Set<string>;
  private readonly commandExecutionEnabled: boolean;
  private readonly commandTimeoutMs: number;
  private readonly maxAuditFiles: number;
  private closed = false;

  constructor(private readonly workspaceRoot: string, vaultKey: string, options: SecretGuardWorkspaceOptions) {
    this.vault = new SecretGuardVault(workspaceRoot, vaultKey);
    this.commandAllowlist = new Set((options.commandAllowlist ?? []).map(normalizeExecutable));
    this.commandExecutionEnabled = options.commandExecutionEnabled === true;
    this.commandTimeoutMs = Math.min(Math.max(options.commandTimeoutMs ?? 30_000, 1_000), 120_000);
    this.maxAuditFiles = Math.min(Math.max(options.maxAuditFiles ?? DEFAULT_MAX_AUDIT_FILES, 1), 20_000);
  }

  readFile(path: string): { path: string; sealedCount: number; content: string } {
    this.assertOpen();
    const target = this.resolveSafePath(path);
    const sealed = sealText(readUtf8File(target), this.workspaceRoot, this.vault);
    return { path: normalizeRelativePath(this.workspaceRoot, target), sealedCount: sealed.count, content: sealed.sealed };
  }

  writeFile(path: string, content: string): { path: string; status: "ok" } {
    this.assertOpen();
    const target = this.resolveSafePath(path);
    const result = unsealText(content, this.vault);
    if (result.unresolved.length > 0) throw new Error(`Unknown Secret Guard placeholder: ${result.unresolved.join(", ")}`);
    if (Buffer.byteLength(result.unsealed, "utf8") > MAX_FILE_BYTES) throw new Error(`Secret Guard refused a file larger than ${MAX_FILE_BYTES} bytes.`);

    mkdirSync(dirname(target), { recursive: true });
    const temporaryPath = `${target}.${process.pid}.${Date.now()}.tmp`;
    writeFileSync(temporaryPath, result.unsealed, { encoding: "utf8", mode: 0o600, flag: "w" });
    renameSync(temporaryPath, target);
    return { path: normalizeRelativePath(this.workspaceRoot, target), status: "ok" };
  }

  auditWorkspace(targetDir = "."): { totalFilesWithSecrets: number; findings: SecretGuardAuditFinding[] } {
    this.assertOpen();
    this.resolveSafePath(targetDir, true);
    return auditWorkspaceFiles(this.workspaceRoot, targetDir, this.maxAuditFiles);
  }

  async execCommand(input: SecretGuardExecInput): Promise<SecretGuardCommandResult> {
    this.assertOpen();
    if (!this.commandExecutionEnabled) throw new Error("Secret Guard command execution is disabled by configuration.");
    if (!input.confirmed) throw new Error("Secret Guard command execution requires explicit confirmation.");
    const executable = normalizeExecutable(input.executable);
    if (!this.commandAllowlist.has(executable)) throw new Error(`Secret Guard executable is not in the command allowlist: ${input.executable}`);
    const cwd = this.resolveSafePath(input.cwd ?? ".", true);
    const args = (input.args ?? []).map((value) => {
      const resolved = unsealText(value, this.vault);
      if (resolved.unresolved.length > 0) throw new Error(`Unknown Secret Guard placeholder: ${resolved.unresolved.join(", ")}`);
      if (resolved.unsealed.includes("\0")) throw new Error("Secret Guard command arguments cannot contain NUL bytes.");
      return resolved.unsealed;
    });

    const childEnvironment = { ...process.env };
    delete childEnvironment.AGENT_GUARDIANS_SECRET_VAULT_KEY;
    delete childEnvironment.AGENT_GUARDIANS_SECRET_COMMAND_ALLOWLIST;
    delete childEnvironment.AGENT_GUARDIANS_SECRET_ALLOW_COMMAND_EXECUTION;

    const timeoutMs = Math.min(Math.max(input.timeoutMs ?? this.commandTimeoutMs, 1_000), this.commandTimeoutMs);
    const stdout: Buffer[] = [];
    const stderr: Buffer[] = [];
    let stdoutBytes = 0;
    let stderrBytes = 0;
    let timedOut = false;

    return await new Promise<SecretGuardCommandResult>((resolvePromise, reject) => {
      const child = spawn(input.executable, args, { cwd, shell: false, env: childEnvironment, windowsHide: true });
      const failOutputLimit = () => {
        if (stdoutBytes <= MAX_OUTPUT_BYTES && stderrBytes <= MAX_OUTPUT_BYTES) return;
        child.kill();
        reject(new Error("Secret Guard command output exceeded the 256 KB per-stream limit."));
      };
      const timer = setTimeout(() => {
        timedOut = true;
        child.kill();
      }, timeoutMs);
      child.stdout.on("data", (chunk: Buffer) => {
        stdoutBytes += chunk.length;
        stdout.push(chunk);
        failOutputLimit();
      });
      child.stderr.on("data", (chunk: Buffer) => {
        stderrBytes += chunk.length;
        stderr.push(chunk);
        failOutputLimit();
      });
      child.once("error", (error) => {
        clearTimeout(timer);
        reject(error);
      });
      child.once("close", (exitCode) => {
        clearTimeout(timer);
        const stdoutText = Buffer.concat(stdout).toString("utf8");
        const stderrText = Buffer.concat(stderr).toString("utf8");
        resolvePromise({
          exitCode: exitCode ?? 1,
          timedOut,
          stdout: sealText(stdoutText, this.workspaceRoot, this.vault).sealed,
          stderr: sealText(stderrText, this.workspaceRoot, this.vault).sealed,
        });
      });
    });
  }

  purgeVault(): void {
    this.assertOpen();
    this.vault.purge();
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.vault.close();
  }

  private resolveSafePath(path: string, allowDirectory = false): string {
    const target = resolveWorkspacePath(this.workspaceRoot, path);
    if (isReservedVaultPath(this.workspaceRoot, target)) throw new Error("Secret Guard vault files cannot be accessed by agent tools.");
    if (!allowDirectory && existsSync(target) && !lstatSync(target).isFile()) throw new Error("Secret Guard file operations require a file path.");
    return target;
  }

  private assertOpen(): void {
    if (this.closed) throw new Error("Secret Guard workspace is closed.");
  }
}
