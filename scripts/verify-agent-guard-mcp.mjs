import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const extensionRoot = path.join(root, "extensions", "shintoghi");
const runtime = process.platform === "win32"
  ? { directory: "win-x64", executable: "InazumaPwsh.exe", codeBinary: "shintoghi-win32-x64.exe" }
  : process.platform === "darwin"
    ? { directory: process.arch === "arm64" ? "osx-arm64" : "osx-x64", executable: "InazumaPwsh", codeBinary: process.arch === "arm64" ? "shintoghi-darwin-arm64" : "shintoghi-darwin-x64" }
    : { directory: process.arch === "arm64" ? "linux-arm64" : "linux-x64", executable: "InazumaPwsh", codeBinary: process.arch === "arm64" ? "shintoghi-linux-arm64" : "shintoghi-linux-x64" };

async function probe(name, command, args, expectedTools, env = {}) {
  const result = await new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: ["pipe", "pipe", "pipe"], env: { ...process.env, ...env } });
    let stdout = "";
    let stderr = "";
    let completed = false;
    const finish = (error, tools) => {
      if (completed) return;
      completed = true;
      clearTimeout(timer);
      child.kill();
      if (error) reject(error);
      else resolve({ tools, stderr });
    };
    const timer = setTimeout(() => finish(new Error(`${name} tools/list timed out`)), 30_000);
    child.stderr.on("data", (chunk) => { stderr = `${stderr}${chunk}`.slice(-8_000); });
    child.on("error", (error) => finish(error));
    child.on("exit", (code) => {
      if (!completed) finish(new Error(`${name} exited before tools/list with code ${code}: ${stderr}`));
    });
    child.stdout.on("data", (chunk) => {
      stdout += chunk.toString();
      const lines = stdout.split(/\r?\n/);
      stdout = lines.pop() ?? "";
      for (const line of lines) {
        if (!line.trim()) continue;
        let message;
        try { message = JSON.parse(line); } catch { continue; }
        if (message.id === 1) {
          child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized", params: {} })}\n`);
          child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} })}\n`);
        } else if (message.id === 2) {
          if (message.error) return finish(new Error(`${name} tools/list failed: ${JSON.stringify(message.error)}`));
          finish(undefined, (message.result?.tools ?? []).map((tool) => tool.name));
        }
      }
    });
    child.stdin.write(`${JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: {
        protocolVersion: "2025-03-26",
        capabilities: {},
        clientInfo: { name: "agent-guard-verifier", version: "1.0.0" },
      },
    })}\n`);
  });

  for (const expected of expectedTools) {
    assert.ok(result.tools.includes(expected), `${name} is missing ${expected}`);
  }
  console.log(JSON.stringify({ name, tools: result.tools }));
}

await probe(
  "Code Guard",
  path.join(extensionRoot, "bin", runtime.codeBinary),
  ["mcp"],
  ["verify_file", "verify_and_rank_candidates"],
);
await probe(
  "Boundary Guard",
  process.execPath,
  [path.join(extensionRoot, "dist", "boundary-guard-mcp-server.js")],
  ["get_boundary_gaps", "verify_4tier_boundaries", "prune_redundant_tests"],
);
await probe(
  "Context Guard",
  process.execPath,
  [
    path.join(extensionRoot, "dist", "context-guard-mcp-proxy.cjs"),
    path.join(extensionRoot, "server", runtime.directory, runtime.executable),
    "--parent-pid",
    String(process.pid),
  ],
  ["guard_context_task", "guard_context_verify", "guard_context_check", "guard_context_handoff"],
  { ELECTRON_RUN_AS_NODE: "1", ZUMA_HANDOFF_ENABLED: "true" },
);
await probe(
  "Reasoning Guard",
  process.execPath,
  [path.join(extensionRoot, "vendor", "think-xray", "mcp.cjs")],
  ["reasoning_anchor", "reasoning_hypothesize", "reasoning_record_event", "reasoning_scan", "reasoning_checkpoint"],
  { THINK_XRAY_WORKSPACE_ROOT: root },
);
await probe(
  "Decision Guard",
  process.execPath,
  [path.join(extensionRoot, "vendor", "hyogi", "mcp-server.cjs")],
  ["decision_review"],
);
await probe(
  "Issue Readiness Guard",
  process.execPath,
  [path.join(extensionRoot, "dist", "issue-readiness-mcp-server.js"), "--workspace", root],
  ["issue_readiness_inspect", "issue_readiness_preview"],
);
await probe(
  "Secret Guard",
  process.execPath,
  [path.join(extensionRoot, "dist", "secret-guard-mcp-server.js"), "--workspace", root],
  ["secret_read_file", "secret_write_file", "secret_exec_command", "secret_audit_workspace"],
  { AGENT_GUARDIANS_SECRET_VAULT_KEY: Buffer.alloc(32, 23).toString("base64") },
);
