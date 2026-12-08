import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { KagiWorkspace } from "./workspace";

function argumentValue(name: string, fallback: string): string {
  const index = process.argv.indexOf(name);
  return index >= 0 && process.argv[index + 1] ? process.argv[index + 1] : fallback;
}

function commandAllowlist(): string[] {
  const raw = process.env.KAGI_COMMAND_ALLOWLIST;
  if (!raw) return [];
  try {
    const values = JSON.parse(raw) as unknown;
    if (!Array.isArray(values) || !values.every((value) => typeof value === "string")) throw new Error("Invalid allowlist");
    return values;
  } catch {
    throw new Error("KAGI_COMMAND_ALLOWLIST must be a JSON array of executable strings.");
  }
}

const workspaceRoot = argumentValue("--workspace", process.cwd());
const vaultKey = process.env.KAGI_VAULT_KEY;
if (!vaultKey) throw new Error("KAGI_VAULT_KEY is required to start the Kagi MCP server.");

const workspace = new KagiWorkspace(workspaceRoot, vaultKey, {
  commandExecutionEnabled: process.env.KAGI_ALLOW_COMMAND_EXECUTION === "1",
  commandAllowlist: commandAllowlist(),
  commandTimeoutMs: Number(process.env.KAGI_COMMAND_TIMEOUT_MS ?? 30_000),
  maxAuditFiles: Number(process.env.KAGI_MAX_AUDIT_FILES ?? 2_000),
});
const server = new McpServer({ name: "kagi-secret-guard-mcp", version: "0.1.0" });
const text = (value: unknown) => ({ content: [{ type: "text" as const, text: JSON.stringify(value) }] });
const pathInput = z.string().min(1).max(4_096);

server.registerTool("kagi_read_file", {
  title: "Read a file with sensitive values sealed",
  description: "Read a UTF-8 workspace file. Secrets and PII are replaced with reversible {{KAGI:TYPE:NN}} placeholders before returning text.",
  inputSchema: { path: pathInput },
  annotations: { readOnlyHint: true, idempotentHint: false },
}, async ({ path }) => text(workspace.readFile(path)));

server.registerTool("kagi_write_file", {
  title: "Write a file with registered Kagi placeholders restored",
  description: "Write a workspace file after restoring registered Kagi placeholders locally. Unknown placeholders are rejected. This tool changes files.",
  inputSchema: { path: pathInput, content: z.string().max(2_000_000) },
  annotations: { readOnlyHint: false, destructiveHint: false },
}, async ({ path, content }) => text(workspace.writeFile(path, content)));

server.registerTool("kagi_exec_command", {
  title: "Run one allowlisted local program with sealed output",
  description: "Run one allowlisted executable without a shell, restore registered placeholders in arguments, and re-seal stdout and stderr. Disabled by default and requires explicit user configuration plus confirmation.",
  inputSchema: {
    executable: z.string().min(1).max(4_096),
    args: z.array(z.string().max(32_000)).max(64).default([]),
    cwd: z.string().min(1).max(4_096).optional(),
    timeoutMs: z.number().int().min(1_000).max(120_000).optional(),
    confirmed: z.boolean().refine((value) => value === true, "Explicit confirmation is required."),
  },
  annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: true },
}, async (input) => text(await workspace.execCommand(input)));

server.registerTool("kagi_audit_workspace", {
  title: "Audit a workspace for unsealed sensitive values",
  description: "Scan text files and return paths, counts, and rule types only. The audit never returns matched secret values.",
  inputSchema: { targetDir: pathInput.default(".") },
  annotations: { readOnlyHint: true, idempotentHint: true },
}, async ({ targetDir }) => text(workspace.auditWorkspace(targetDir)));

async function main(): Promise<void> {
  await server.connect(new StdioServerTransport());
}

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => {
    workspace.close();
    process.exit(0);
  });
}

main().catch((error: unknown) => {
  workspace.close();
  console.error(error);
  process.exitCode = 1;
});
