import { spawn } from "node:child_process";
import { createInterface } from "node:readline";

const aliases = new Map([
  ["contexttrim_task", "guard_context_task"],
  ["contexttrim_shell", "guard_context_shell"],
  ["contexttrim_verify", "guard_context_verify"],
  ["contexttrim_read", "guard_context_read"],
  ["contexttrim_evidence", "guard_context_evidence"],
  ["contexttrim_guard", "guard_context_check"],
  ["contexttrim_handoff", "guard_context_handoff"],
]);

const reverseAliases = new Map([...aliases].map(([internal, external]) => [external, internal]));

function record(value: unknown): Record<string, unknown> | undefined {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}

export function renameExternalTool(internalName: string): string {
  return aliases.get(internalName) ?? internalName;
}

export function renameInternalTool(externalName: string): string {
  return reverseAliases.get(externalName) ?? externalName;
}

export function rewriteClientMessage(value: unknown): unknown {
  const message = record(value);
  if (!message || message.method !== "tools/call") return value;
  const params = record(message.params);
  if (!params || typeof params.name !== "string") return value;
  return { ...message, params: { ...params, name: renameInternalTool(params.name) } };
}

export function rewriteServerMessage(value: unknown): unknown {
  const message = record(value);
  const result = record(message?.result);
  if (!message || !result || !Array.isArray(result.tools)) return value;
  return {
    ...message,
    result: {
      ...result,
      tools: result.tools.map((tool) => {
        const definition = record(tool);
        return definition && typeof definition.name === "string"
          ? { ...definition, name: renameExternalTool(definition.name) }
          : tool;
      }),
    },
  };
}

export function runContextMcpProxy(command: string, args: string[]): void {
  const child = spawn(command, args, { stdio: ["pipe", "pipe", "pipe"], env: process.env, windowsHide: true });
  const stdinLines = createInterface({ input: process.stdin, crlfDelay: Infinity });
  const stdoutLines = createInterface({ input: child.stdout, crlfDelay: Infinity });
  const writeLine = (line: string): void => {
    if (!process.stdout.write(`${line}\n`)) {
      stdoutLines.pause();
      process.stdout.once("drain", () => stdoutLines.resume());
    }
  };
  const writeChild = (line: string): void => {
    if (!child.stdin.writable || child.stdin.destroyed) return;
    if (!child.stdin.write(`${line}\n`)) {
      stdinLines.pause();
      child.stdin.once("drain", () => stdinLines.resume());
    }
  };

  stdinLines.on("line", (line) => {
    if (!line.trim()) return;
    try {
      writeChild(JSON.stringify(rewriteClientMessage(JSON.parse(line))));
    } catch {
      writeChild(line);
    }
  });
  stdinLines.once("close", () => child.stdin.end());
  stdoutLines.on("line", (line) => {
    if (!line.trim()) return;
    try {
      writeLine(JSON.stringify(rewriteServerMessage(JSON.parse(line))));
    } catch {
      writeLine(line);
    }
  });
  child.stdin.on("error", (error) => {
    if ((error as NodeJS.ErrnoException).code !== "EPIPE") process.stderr.write(`Context Guard MCP proxy input failed: ${error.message}\n`);
  });
  process.stdout.once("close", () => {
    stdoutLines.close();
    child.kill();
  });
  process.stdout.on("error", (error) => {
    if ((error as NodeJS.ErrnoException).code !== "EPIPE") process.stderr.write(`Context Guard MCP proxy output failed: ${error.message}\n`);
  });
  child.stderr.on("data", (chunk: Buffer) => process.stderr.write(chunk));
  child.once("error", (error) => {
    process.stderr.write(`Context Guard MCP proxy failed: ${error.message}\n`);
    process.exitCode = 1;
  });
  child.once("close", (code) => {
    stdinLines.close();
    stdoutLines.close();
    process.exitCode = code ?? 1;
  });
  for (const signal of ["SIGINT", "SIGTERM"] as const) process.once(signal, () => child.kill(signal));
}

if (require.main === module) {
  const [command, ...args] = process.argv.slice(2);
  if (!command) {
    process.stderr.write("Context Guard MCP proxy requires a server executable.\n");
    process.exitCode = 2;
  } else runContextMcpProxy(command, args);
}
