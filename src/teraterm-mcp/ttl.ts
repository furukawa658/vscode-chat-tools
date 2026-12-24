export type Protocol = "ssh" | "telnet" | "serial";

export interface SessionSpec {
  protocol: Protocol;
  host?: string;
  port?: number;
  comPort?: number;
  baudRate?: number;
  user?: string;
  password?: string;
  commands: string[];
  prompts: string[];
  timeoutSeconds: number;
  logPath: string;
}

export interface SessionPreflightSpec extends Omit<SessionSpec, "user" | "password" | "logPath"> {
  credentialName?: string;
}

export interface SessionPreflightFinding {
  ruleId: "TTX-001" | "TTX-002" | "TTX-003" | "TTX-004";
  severity: "error" | "warning";
  message: string;
}

export interface SessionPreflightResult {
  status: "ready" | "ready-with-warnings" | "blocked";
  endpoint: string;
  findings: SessionPreflightFinding[];
}

export const OK_MARKER = "MCP_STATUS:OK";
export const CONNECT_FAILED_MARKER = "MCP_STATUS:CONNECT_FAILED";
export const TIMEOUT_MARKER = "MCP_STATUS:TIMEOUT";

const HOST = /^[A-Za-z0-9]([A-Za-z0-9.:-]{0,251}[A-Za-z0-9])?$/;
const USER = /^[A-Za-z0-9._@\\-]{1,64}$/;
const CREDENTIAL_NAME = /^[A-Za-z0-9._-]{1,64}$/;

const DANGEROUS: RegExp[] = [
  /^(reload|reboot|shutdown|halt|poweroff)\b/i,
  /^init\s+[06]\b/i,
  /^write\s+erase\b/i,
  /^erase\b/i,
  /^format\b/i,
  /^delete\b/i,
  /^factory-?reset\b/i,
  /^rm\s+(-\w*\s+)*-\w*[rf]/i,
  /^mkfs\b/i,
  /^dd\s+.*\bof=\/dev\//i,
  /^(sudo\s+)?(reboot|shutdown|halt|poweroff|init\s+[06])\b/i,
];

export function assertCredentialName(name: string): string {
  if (!CREDENTIAL_NAME.test(name)) throw new Error("Credential name may only contain letters, digits, '.', '_' and '-' (max 64).");
  return name;
}

export function assertHost(host: string): string {
  if (!HOST.test(host)) throw new Error("Host contains characters that are not allowed.");
  return host;
}

export function assertUser(user: string): string {
  if (!USER.test(user)) throw new Error("User contains characters that are not allowed.");
  return user;
}

export function splitCommandSegments(command: string): string[] {
  return command
    .split(/;|&&|\|\||\||\r?\n|`|\$\(/)
    .map((segment) => segment.trim().replace(/^(sudo|nohup|time)\s+/i, "").trim())
    .filter(Boolean);
}

export function findDangerousCommand(command: string): string | undefined {
  for (const segment of splitCommandSegments(command)) {
    if (DANGEROUS.some((pattern) => pattern.test(segment))) return segment;
  }
  return undefined;
}

export function assertSafeCommands(commands: string[]): void {
  for (const command of commands) {
    if (/[\r\n\0]/.test(command)) throw new Error("A command must be a single line without control characters.");
    const bad = findDangerousCommand(command);
    if (bad) throw new Error(`Blocked dangerous command: ${bad}`);
  }
}

export function preflightSession(spec: SessionPreflightSpec): SessionPreflightResult {
  const findings: SessionPreflightFinding[] = [];
  let endpoint: string;

  try {
    if (spec.protocol === "serial") {
      if (!spec.comPort || !Number.isInteger(spec.comPort) || spec.comPort < 1 || spec.comPort > 256) {
        throw new Error("comPort must be 1-256.");
      }
      const baudRate = spec.baudRate ?? 9600;
      if (!Number.isInteger(baudRate) || baudRate < 300 || baudRate > 4000000) {
        throw new Error("baudRate must be 300-4000000.");
      }
      endpoint = `serial://COM${spec.comPort}@${baudRate}`;
    } else {
      const host = assertHost(spec.host ?? "");
      const port = spec.port ?? (spec.protocol === "ssh" ? 22 : 23);
      if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("port must be 1-65535.");
      endpoint = `${spec.protocol}://${host}:${port}`;
    }

    if (spec.protocol === "ssh" && spec.credentialName === undefined) {
      findings.push({ ruleId: "TTX-003", severity: "warning", message: "No saved SSH credential was selected." });
    }
    if (spec.credentialName !== undefined) assertCredentialName(spec.credentialName);
    if (spec.protocol === "telnet") {
      findings.push({ ruleId: "TTX-002", severity: "warning", message: "Telnet sends session traffic without transport encryption." });
    }
  } catch (error) {
    endpoint = spec.protocol;
    findings.push({ ruleId: "TTX-004", severity: "error", message: (error as Error).message });
  }

  for (const command of spec.commands) {
    if (/[\r\n\0]/.test(command)) {
      findings.push({ ruleId: "TTX-001", severity: "error", message: "A command must be a single line without control characters." });
      continue;
    }
    const bad = findDangerousCommand(command);
    if (bad) findings.push({ ruleId: "TTX-001", severity: "error", message: `Blocked dangerous command: ${bad}` });
  }

  return {
    status: findings.some(({ severity }) => severity === "error")
      ? "blocked"
      : findings.length > 0
        ? "ready-with-warnings"
        : "ready",
    endpoint,
    findings,
  };
}

/** TTL string literal: printable text stays in quotes, other characters become #<code>. */
export function ttlString(value: string): string {
  let out = "";
  let inQuote = false;
  for (const char of value) {
    const code = char.codePointAt(0)!;
    if (code >= 0x20 && code !== 0x27 && code !== 0x7f) {
      if (!inQuote) { out += "'"; inQuote = true; }
      out += char;
    } else {
      if (inQuote) { out += "'"; inQuote = false; }
      out += `#${code}`;
    }
  }
  if (inQuote) out += "'";
  return out === "" ? "''" : out;
}

export function buildTtl(spec: SessionSpec): string {
  assertSafeCommands(spec.commands);
  const lines: string[] = [`timeout = ${Math.max(1, Math.floor(spec.timeoutSeconds))}`];
  let connect: string;
  if (spec.protocol === "serial") {
    if (!spec.comPort || spec.comPort < 1 || spec.comPort > 256) throw new Error("comPort must be 1-256.");
    connect = `/C=${Math.floor(spec.comPort)} /BAUD=${Math.floor(spec.baudRate ?? 9600)}`;
  } else {
    const host = assertHost(spec.host ?? "");
    const port = spec.port ?? (spec.protocol === "ssh" ? 22 : 23);
    if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("port must be 1-65535.");
    connect = `${host}:${port}`;
    if (spec.protocol === "telnet") connect += " /nossh";
    else {
      connect += " /ssh /2 /nosecuritywarning";
      if (spec.user !== undefined) {
        connect += ` /auth=password /user=${assertUser(spec.user)}`;
        if (spec.password === undefined) throw new Error("A password is required for SSH password authentication.");
        if (/[\s\0]/.test(spec.password)) throw new Error("Passwords containing whitespace are not supported on the Tera Term command line.");
      }
    }
  }
  if (spec.protocol === "ssh" && spec.user !== undefined) {
    // /passwd contains the secret; ttlString keeps quotes and control characters safe.
    lines.push(`connect ${ttlString(connect)}#32${ttlString(`/passwd=${spec.password}`)}`);
  } else {
    lines.push(`connect ${ttlString(connect)}`);
  }
  lines.push("if result <> 2 then");
  lines.push(`  logopen ${ttlString(spec.logPath)} 0 0 1 0 1`);
  lines.push(`  logwrite ${ttlString(CONNECT_FAILED_MARKER)}`);
  lines.push("  logclose");
  lines.push("  end");
  lines.push("endif");
  lines.push(`logopen ${ttlString(spec.logPath)} 0 0 1 0 1`);
  const prompts = spec.prompts.slice(0, 10).map(ttlString).join(" ");
  lines.push(`wait ${prompts}`);
  lines.push("if result = 0 then");
  lines.push(`  logwrite ${ttlString(TIMEOUT_MARKER)}`);
  lines.push("  logclose");
  lines.push("  closett");
  lines.push("  end");
  lines.push("endif");
  for (const command of spec.commands) {
    lines.push(`sendln ${ttlString(command)}`);
    lines.push(`wait ${prompts}`);
    lines.push("if result = 0 then");
    lines.push(`  logwrite ${ttlString(TIMEOUT_MARKER)}`);
    lines.push("  logclose");
    lines.push("  closett");
    lines.push("  end");
    lines.push("endif");
  }
  lines.push(`logwrite ${ttlString(OK_MARKER)}`);
  lines.push("logclose");
  lines.push("closett");
  lines.push("end");
  return lines.join("\r\n") + "\r\n";
}

export function redact(text: string, secrets: string[]): string {
  let out = text.replace(/\x1b\[[0-9;?]*[ -\/]*[@-~]/g, "").replace(/\x1b[()][A-Za-z0-9]/g, "");
  for (const secret of secrets.filter((value) => value.length > 0).sort((a, b) => b.length - a.length)) {
    out = out.split(secret).join("********");
  }
  return out;
}

export type SessionStatus = "ok" | "connect_failed" | "command_timeout" | "unknown";

export function sessionStatus(log: string): SessionStatus {
  if (log.includes(CONNECT_FAILED_MARKER)) return "connect_failed";
  if (log.includes(TIMEOUT_MARKER)) return "command_timeout";
  if (log.includes(OK_MARKER)) return "ok";
  return "unknown";
}
