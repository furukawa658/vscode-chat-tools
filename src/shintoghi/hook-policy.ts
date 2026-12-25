export interface AgentGuardiansPolicy {
  protectedFilePatterns?: string[];
  protectedFilesEnabled?: boolean;
  destructiveCommandsEnabled?: boolean;
  repeatFailureThreshold?: number;
  allowlist?: string[];
}

export interface HookEvent {
  hook_event_name?: string;
  toolName?: string;
  toolArgs?: unknown;
  cwd?: string;
}

export interface HookFailure {
  command: string;
  count: number;
  timestamp: number;
}

export interface HookState {
  failures?: HookFailure[];
}

export interface HookDecision {
  permissionDecision?: "deny";
  permissionDecisionReason?: string;
  additionalContext?: string;
}

const DEFAULT_PROTECTED_PATTERNS = [
  "(^|[/\\\\])\\.env(?:\\.|$)",
  "(^|[/\\\\])(?:credentials?|secrets?)(?:\\.|[/\\\\]|$)",
  "\\.(?:pem|key|p12|pfx)$",
  "(?:id_rsa|id_ed25519|\.npmrc|\.netrc|\.aws[/\\\\]credentials|\.kube[/\\\\]config)$",
];

const DESTRUCTIVE_COMMAND_PATTERNS = [
  /\brm\s+(?:-\w*\s+)*-r[f]?\b[\s\S]*/i,
  /\bRemove-Item\b[\s\S]*-Recurse\b[\s\S]*(?:-Force\b|\/Q\b)/i,
  /\bgit\s+(?:reset\s+--hard|clean\s+-\S*f\S*|checkout\s+--\s+\.)\b/i,
  /\b(?:git\s+push\s+--force|git\s+push\s+-f)\b/i,
  /\b(?:format(?:\.com)?\s+[a-z]:|mkfs\.|dd\s+[^\n]*\bof=\/dev\/)/i,
  /\b(?:Shutdown|Restart-Computer)\b/i,
];

const READ_TOOL_PATTERN = /(?:^|[_\-.])(?:read(?:_file)?|view_file|open_file)(?:$|[_\-.])/i;
const EXECUTION_TOOL_PATTERN = /(?:terminal|shell|command|execute|run)/i;

function record(value: unknown): Record<string, unknown> | undefined {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined;
}

function firstString(args: Record<string, unknown>, keys: string[]): string | undefined {
  for (const key of keys) {
    const value = args[key];
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return undefined;
}

function normalizedPath(value: string): string {
  return value.replace(/^file:\/\/\//i, "").replaceAll("\\", "/").toLowerCase();
}

export function toolPath(event: HookEvent): string | undefined {
  const args = record(event.toolArgs);
  if (!args) return undefined;
  const nested = record(args.input);
  return firstString(args, ["filePath", "path", "uri", "target", "file"])
    ?? (nested ? firstString(nested, ["filePath", "path", "uri", "target", "file"]) : undefined);
}

export function toolCommand(event: HookEvent): string | undefined {
  const args = record(event.toolArgs);
  if (!args) return undefined;
  const nested = record(args.input);
  return firstString(args, ["command", "script", "cmd", "commandLine"])
    ?? (nested ? firstString(nested, ["command", "script", "cmd", "commandLine"]) : undefined);
}

export function isProtectedPath(path: string, policy: AgentGuardiansPolicy = {}): boolean {
  const normalized = normalizedPath(path);
  if (/(?:^|\/)\.env\.example(?:\..*)?$/i.test(normalized) || (policy.allowlist ?? []).some((item) => normalized === normalizedPath(item))) return false;
  const patterns = policy.protectedFilePatterns ?? DEFAULT_PROTECTED_PATTERNS;
  return patterns.some((source) => {
    try {
      return new RegExp(source, "i").test(normalized);
    } catch {
      return false;
    }
  });
}

export function isDestructiveCommand(command: string): boolean {
  return DESTRUCTIVE_COMMAND_PATTERNS.some((pattern) => pattern.test(command));
}

export function evaluatePreToolUse(event: HookEvent, policy: AgentGuardiansPolicy = {}, state: HookState = {}): HookDecision {
  const toolName = event.toolName ?? "";
  if (policy.protectedFilesEnabled !== false && READ_TOOL_PATTERN.test(toolName)) {
    const path = toolPath(event);
    if (path && isProtectedPath(path, policy)) {
      return {
        permissionDecision: "deny",
        permissionDecisionReason: "Agent Guardians blocked reading a file likely to contain secrets. Use Secret Guard secret_read_file, or add an explicit allowlist entry after review.",
      };
    }
  }

  if (EXECUTION_TOOL_PATTERN.test(toolName)) {
    const command = toolCommand(event);
    if (command && policy.destructiveCommandsEnabled !== false && isDestructiveCommand(command)) {
      return {
        permissionDecision: "deny",
        permissionDecisionReason: "Agent Guardians blocked a destructive command. Review its scope and run it manually outside the agent session.",
      };
    }
    if (command) {
      const threshold = Math.max(2, policy.repeatFailureThreshold ?? 3);
      const failureCount = (state.failures ?? []).filter((failure) => failure.command === command).reduce((maximum, failure) => Math.max(maximum, failure.count), 0);
      if (failureCount >= threshold) {
        return {
          permissionDecision: "deny",
          permissionDecisionReason: `Agent Guardians blocked a repeated failed command (${failureCount} identical failures). Inspect the root cause or reset the guard after changing the implementation.`,
        };
      }
    }
  }
  return {};
}
