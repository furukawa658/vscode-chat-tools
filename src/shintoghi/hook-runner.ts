import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { open, stat, unlink } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join, parse, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { evaluatePreToolUse, type AgentGuardiansPolicy, type HookEvent, type HookState, toolCommand } from "./hook-policy";

interface PolicyFile {
  hooks?: AgentGuardiansPolicy;
}

interface PersistedFailure {
  hash: string;
  count: number;
  timestamp: number;
}

interface PersistedState {
  version: 1;
  failures: PersistedFailure[];
  blocked: {
    protectedFile: number;
    destructiveCommand: number;
    repeatedFailure: number;
  };
  updatedAt: number;
}

const emptyState = (): PersistedState => ({
  version: 1,
  failures: [],
  blocked: { protectedFile: 0, destructiveCommand: 0, repeatedFailure: 0 },
  updatedAt: Date.now(),
});

function homeForCopilot(): string {
  return process.env.COPILOT_HOME?.trim() || join(homedir(), ".copilot");
}

function statePath(): string {
  return process.env.AGENT_GUARDIANS_HOOK_STATE?.trim() || join(homeForCopilot(), "agent-guardians", "hook-state.json");
}

function normalizeCommand(command: string): string {
  return command.trim().replace(/\s+/g, " ");
}

function fingerprint(command: string): string {
  return createHash("sha256").update(normalizeCommand(command), "utf8").digest("hex");
}

function parseStateFile(target: string): PersistedState | undefined {
  if (!existsSync(target)) return undefined;
  try {
    const parsed = JSON.parse(readFileSync(target, "utf8")) as Partial<PersistedState>;
    if (parsed.version !== 1 || !Array.isArray(parsed.failures) || typeof parsed.blocked !== "object") return undefined;
    return {
      version: 1,
      failures: parsed.failures.filter((item): item is PersistedFailure => typeof item?.hash === "string" && typeof item?.count === "number" && typeof item?.timestamp === "number"),
      blocked: {
        protectedFile: Number(parsed.blocked?.protectedFile) || 0,
        destructiveCommand: Number(parsed.blocked?.destructiveCommand) || 0,
        repeatedFailure: Number(parsed.blocked?.repeatedFailure) || 0,
      },
      updatedAt: Number(parsed.updatedAt) || Date.now(),
    };
  } catch {
    return undefined;
  }
}

function readState(): PersistedState {
  const target = statePath();
  return parseStateFile(target) ?? parseStateFile(`${target}.bak`) ?? emptyState();
}

function writeState(state: PersistedState): void {
  const target = statePath();
  const backup = `${target}.bak`;
  mkdirSync(dirname(target), { recursive: true });
  if (parseStateFile(target)) copyFileSync(target, backup);
  const temporary = `${target}.${process.pid}.${Date.now()}.tmp`;
  const next = { ...state, updatedAt: Date.now() };
  writeFileSync(temporary, `${JSON.stringify(next, null, 2)}\n`, { encoding: "utf8", mode: 0o600 });
  renameSync(temporary, target);
}

async function withStateLock<T>(operation: () => T): Promise<T> {
  const target = statePath();
  const lockPath = `${target}.lock`;
  mkdirSync(dirname(target), { recursive: true });
  const deadline = Date.now() + 3_000;
  while (true) {
    try {
      const lock = await open(lockPath, "wx", 0o600);
      try {
        await lock.writeFile(`${process.pid}\n`, "utf8");
        return operation();
      } finally {
        await lock.close();
        await unlink(lockPath).catch(() => undefined);
      }
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code !== "EEXIST" && code !== "EPERM") throw error;
      try {
        const info = await stat(lockPath);
        const owner = Number(readFileSync(lockPath, "utf8").trim());
        let ownerIsAlive = Number.isSafeInteger(owner) && owner > 0;
        if (ownerIsAlive) {
          try { process.kill(owner, 0); } catch (error) {
            ownerIsAlive = (error as NodeJS.ErrnoException).code !== "ESRCH";
          }
        }
        if (!ownerIsAlive && Date.now() - info.mtimeMs > 100) await unlink(lockPath);
      } catch {
        // Another hook may have released the lock while stale state was inspected.
      }
      if (Date.now() >= deadline) throw new Error("Agent Guardians timed out waiting for the hook state lock.");
      await delay(20);
    }
  }
}

function retainFailures(failures: PersistedFailure[], preserveHash?: string): PersistedFailure[] {
  const recent = failures.filter((failure) => Date.now() - failure.timestamp < 60 * 60 * 1000);
  if (recent.length <= 100) return recent;
  const preserved = preserveHash ? recent.find((failure) => failure.hash === preserveHash) : undefined;
  const candidates = preserved ? recent.filter((failure) => failure !== preserved) : recent;
  const highest = candidates.sort((left, right) => right.count - left.count || right.timestamp - left.timestamp).slice(0, preserved ? 99 : 100);
  return preserved ? [...highest, preserved] : highest;
}

function findPolicyFile(start: string): string | undefined {
  let current = resolve(start);
  while (true) {
    const candidate = join(current, ".agent-guardians.json");
    if (existsSync(candidate)) return candidate;
    const parent = dirname(current);
    if (parent === current || current === parse(current).root) return undefined;
    current = parent;
  }
}

function loadPolicy(event: HookEvent): AgentGuardiansPolicy {
  const file = findPolicyFile(event.cwd || process.cwd());
  if (!file) return {};
  try {
    const parsed = JSON.parse(readFileSync(file, "utf8")) as PolicyFile;
    return typeof parsed.hooks === "object" && parsed.hooks !== null ? parsed.hooks : {};
  } catch (error) {
    process.stderr.write(`Agent Guardians ignored invalid policy ${file}: ${error instanceof Error ? error.message : String(error)}\n`);
    return {};
  }
}

function policyState(persisted: PersistedState, command: string | undefined): HookState {
  if (!command) return {};
  const hash = fingerprint(command);
  return {
    failures: persisted.failures
      .filter((failure) => failure.hash === hash)
      .map((failure) => ({ command: normalizeCommand(command), count: failure.count, timestamp: failure.timestamp })),
  };
}

function classifyDenial(reason: string): keyof PersistedState["blocked"] {
  if (/protected|secret.*file/i.test(reason)) return "protectedFile";
  if (/destructive/i.test(reason)) return "destructiveCommand";
  return "repeatedFailure";
}

function exitCode(event: HookEvent & Record<string, unknown>): number | undefined {
  const candidate = [event.toolResponse, event.toolResult, event.result, event.output]
    .map((value) => typeof value === "object" && value !== null ? value as Record<string, unknown> : undefined)
    .find(Boolean);
  const direct = candidate?.exitCode ?? candidate?.exit_code ?? event.exitCode ?? event.exit_code;
  const code = typeof direct === "number"
    ? direct
    : typeof direct === "string" && /^-?\d+$/.test(direct)
      ? Number(direct)
      : undefined;
  if (code === undefined || !Number.isSafeInteger(code) || code < -2_147_483_648 || code > 2_147_483_647) return undefined;
  return code;
}

export async function runHook(stdin = process.stdin, stdout = process.stdout): Promise<void> {
  const chunks: Buffer[] = [];
  for await (const chunk of stdin) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  const event = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}") as HookEvent & Record<string, unknown>;
  const eventName = String(event.hook_event_name ?? "preToolUse");
  const output = await withStateLock(() => {
    const state = readState();
    if (/^(?:preToolUse|PreToolUse)$/i.test(eventName)) {
      const decision = evaluatePreToolUse(event, loadPolicy(event), policyState(state, toolCommand(event)));
      if (decision.permissionDecision === "deny") {
        state.blocked[classifyDenial(decision.permissionDecisionReason ?? "")] += 1;
        writeState(state);
      }
      return JSON.stringify(decision);
    }

    if (/^(?:postToolUse|PostToolUse)$/i.test(eventName)) {
      const command = toolCommand(event);
      const code = exitCode(event);
      if (command && code !== undefined) {
        const hash = fingerprint(command);
        state.failures = retainFailures(state.failures, hash);
        const existing = state.failures.find((failure) => failure.hash === hash);
        if (code === 0) state.failures = state.failures.filter((failure) => failure.hash !== hash);
        else if (existing) {
          existing.count += 1;
          existing.timestamp = Date.now();
        } else state.failures.push({ hash, count: 1, timestamp: Date.now() });
        state.failures = retainFailures(state.failures, code === 0 ? undefined : hash);
        writeState(state);
      }
    }
    return "{}";
  });
  stdout.write(output);
}

if (require.main === module) {
  void runHook().catch((error: unknown) => {
    process.stderr.write(`Agent Guardians hook failed: ${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 2;
  });
}
