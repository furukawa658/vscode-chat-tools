import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { SecretGuardWorkspace } from "../src/kagi/workspace";

const roots: string[] = [];
const vaultKey = Buffer.alloc(32, 11).toString("base64");
const testOpenAiKey = ["sk-proj-", "a".repeat(32)].join("");
const testGitHubToken = ["ghp_", "b".repeat(36)].join("");

function workspace(): string {
  const root = mkdtempSync(join(tmpdir(), "kagi-workspace-"));
  roots.push(root);
  return root;
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe("Secret Guard workspace operations", () => {
  test("reads sealed text, writes registered placeholders, and blocks forged tokens", () => {
    const root = workspace();
    const sourcePath = join(root, "app.env");
    writeFileSync(sourcePath, `OPENAI_API_KEY=${testOpenAiKey}\n`);
    const operation = new SecretGuardWorkspace(root, vaultKey, {});

    const read = operation.readFile("app.env");
    expect(read.sealedCount).toBe(1);
    expect(read.content).not.toContain("sk-proj-");
    expect(read.content).toContain("{{GUARDIAN:OPENAI_KEY:01}}");

    operation.writeFile("config.txt", `copy=${read.content.trim()}\n`);
    expect(readFileSync(join(root, "config.txt"), "utf8")).toContain("sk-proj-");
    expect(() => operation.writeFile("bad.txt", "{{GUARDIAN:OPENAI_KEY:99}}"))
      .toThrow("Unknown Secret Guard placeholder");
    operation.close();
  });

  test("creates restored secret files with owner-only permissions on Unix", () => {
    if (process.platform === "win32") return;
    const root = workspace();
    const operation = new SecretGuardWorkspace(root, vaultKey, {});
    operation.writeFile("plain.txt", "public");
    expect(statSync(join(root, "plain.txt")).mode & 0o777).toBe(0o600);
    operation.close();
  });

  test("audits files without returning values or creating a vault", () => {
    const root = workspace();
    mkdirSync(join(root, "src"));
    const secret = testGitHubToken;
    writeFileSync(join(root, "src", "a.ts"), `const token = '${secret}';`);
    const operation = new SecretGuardWorkspace(root, vaultKey, {});

    const report = operation.auditWorkspace("src");
    expect(report.totalFilesWithSecrets).toBe(1);
    expect(report.findings).toEqual([{ path: "src/a.ts", secretCount: 1, types: ["GITHUB_TOKEN"] }]);
    expect(JSON.stringify(report)).not.toContain(secret);
    expect(Bun.file(join(root, ".vscode", "agent-guardians.secret.enc")).size).toBe(0);
    operation.close();
  });

  test("rejects workspace traversal and symlink reads", () => {
    const root = workspace();
    const outside = workspace();
    writeFileSync(join(outside, "secret.txt"), "outside");
    symlinkSync(outside, join(root, "outside-link"), process.platform === "win32" ? "junction" : "dir");
    const operation = new SecretGuardWorkspace(root, vaultKey, {});

    expect(() => operation.readFile("../secret.txt")).toThrow("outside workspace");
    expect(() => operation.readFile("outside-link/secret.txt")).toThrow("outside workspace");
    operation.close();
  });

  test("executes only allowlisted programs without a shell and re-seals output", async () => {
    const root = workspace();
    writeFileSync(join(root, "app.env"), `OPENAI_API_KEY=${testOpenAiKey}\n`);
    const operation = new SecretGuardWorkspace(root, vaultKey, {
      commandExecutionEnabled: true,
      commandAllowlist: [process.execPath],
      commandTimeoutMs: 5_000,
    });
    const read = operation.readFile("app.env");
    const placeholder = read.content.match(/\{\{GUARDIAN:OPENAI_KEY:\d+\}\}/)?.[0];
    expect(placeholder).toBeDefined();

    const result = await operation.execCommand({
      executable: process.execPath,
      args: ["-e", "console.log(process.argv[1]); console.error(process.argv[1]);", placeholder!],
      cwd: ".",
      confirmed: true,
    });
    expect(result.exitCode).toBe(0);
    expect(result.stdout).not.toContain("sk-proj-");
    expect(result.stderr).not.toContain("sk-proj-");
    expect(result.stdout).toContain("{{GUARDIAN:OPENAI_KEY:01}}");
    operation.close();
  });

  test("rejects command execution unless enabled, confirmed, and allowlisted", async () => {
    const root = workspace();
    const disabled = new SecretGuardWorkspace(root, vaultKey, {});
    const input = { executable: process.execPath, args: ["-e", "process.exit(0)"], confirmed: true };
    await expect(disabled.execCommand(input)).rejects.toThrow("disabled");
    disabled.close();

    const enabled = new SecretGuardWorkspace(root, vaultKey, {
      commandExecutionEnabled: true,
      commandAllowlist: [process.execPath],
    });
    await expect(enabled.execCommand({ ...input, confirmed: false })).rejects.toThrow("confirmation");
    await expect(enabled.execCommand({ ...input, executable: "powershell.exe" })).rejects.toThrow("allowlist");
    enabled.close();
  });
});
