import { afterEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { auditText, loadWorkspaceRules, sealText, unsealText } from "../src/kagi/scanner";
import { SecretGuardVault } from "../src/kagi/vault";
import { resolveWorkspacePath } from "../src/kagi/paths";

const roots: string[] = [];
const vaultKey = Buffer.alloc(32, 7).toString("base64");
const testOpenAiKey = ["sk-proj-", "a".repeat(32)].join("");
const testGitHubToken = ["ghp_", "b".repeat(36)].join("");

function workspace(): string {
  const root = mkdtempSync(join(tmpdir(), "kagi-core-"));
  roots.push(root);
  return root;
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe("Secret Guard scanner", () => {
  test("seals and unseals typed credentials without exposing raw values", () => {
    const root = workspace();
    const vault = new SecretGuardVault(root, vaultKey);
    const source = `OPENAI_API_KEY=${testOpenAiKey}\nemail=tanaka@example.co.jp\n`;

    const first = sealText(source, root, vault);
    const second = sealText(source, root, vault);

    expect(first.count).toBe(2);
    expect(first.sealed).not.toContain("sk-proj-");
    expect(first.sealed).toContain("{{GUARDIAN:OPENAI_KEY:01}}");
    expect(first.sealed).toContain("{{GUARDIAN:EMAIL:01}}");
    expect(second.sealed).toBe(first.sealed);
    expect(unsealText(first.sealed, vault)).toEqual({ unsealed: source, unresolved: [] });
    vault.close();
  });

  test("applies custom exact-match allowlists and custom rules", () => {
    const root = workspace();
    writeFileSync(join(root, ".agent-guardians.json"), JSON.stringify({
      extraRules: [{ type: "tenant", regex: "\\bTNT-[0-9]{8}\\b" }],
      allowlist: ["TNT-00000000"],
    }));
    const { rules } = loadWorkspaceRules(root);
    const vault = new SecretGuardVault(root, vaultKey);

    expect(rules.some((rule) => rule.type === "TENANT")).toBe(true);
    const result = sealText("a TNT-00000000 b TNT-12345678", root, vault);
    expect(result.sealed).toContain("TNT-00000000");
    expect(result.sealed).toContain("{{GUARDIAN:TENANT:01}}");
    expect(result.sealed).not.toContain("TNT-12345678");
    vault.close();
  });

  test("audit counts findings without creating a vault", () => {
    const root = workspace();
    const report = auditText(`token=${testGitHubToken}\nplain`, root);

    expect(report.count).toBe(1);
    expect(report.types).toEqual(["GITHUB_TOKEN"]);
    expect(existsSync(join(root, ".vscode", "agent-guardians.secret.enc"))).toBe(false);
  });

  test("rejects custom rules with nested quantifiers before matching", () => {
    const root = workspace();
    writeFileSync(join(root, ".agent-guardians.json"), JSON.stringify({
      extraRules: [{ type: "UNSAFE", regex: "(a+)+$" }],
    }));

    expect(() => loadWorkspaceRules(root)).toThrow("Unsafe Secret Guard regex");
  });

  test("rejects overlapping variable quantifiers in custom rules", () => {
    const root = workspace();
    writeFileSync(join(root, ".agent-guardians.json"), JSON.stringify({
      extraRules: [{ type: "SLOW", regex: "a*a*a*a*a*b$" }],
    }));

    expect(() => loadWorkspaceRules(root)).toThrow("Unsafe Secret Guard regex");
  });

  test("reports unresolved or forged placeholders", () => {
    const root = workspace();
    const vault = new SecretGuardVault(root, vaultKey);
    expect(unsealText("value={{GUARDIAN:OPENAI_KEY:99}}", vault)).toEqual({
      unsealed: "value={{GUARDIAN:OPENAI_KEY:99}}",
      unresolved: ["{{GUARDIAN:OPENAI_KEY:99}}"],
    });
    vault.close();
  });
});

describe("Secret Guard vault", () => {
  test("encrypts raw values at rest and decrypts them after reopen", () => {
    const root = workspace();
    const secret = "postgres://admin:correct-horse@example.local/app";
    const vault = new SecretGuardVault(root, vaultKey);
    const placeholder = vault.getOrCreatePlaceholder("DB_URI", secret);
    vault.close();

    const encrypted = readFileSync(join(root, ".vscode", "agent-guardians.secret.enc"), "utf8");
    expect(encrypted).not.toContain(secret);
    expect(encrypted).not.toContain("DB_URI");

    const reopened = new SecretGuardVault(root, vaultKey);
    expect(reopened.resolvePlaceholder(placeholder)).toBe(secret);
    reopened.close();
  });

  test("rejects a vault opened with a different key", () => {
    const root = workspace();
    const vault = new SecretGuardVault(root, vaultKey);
    vault.getOrCreatePlaceholder("EMAIL", "private@example.co.jp");
    vault.close();

    expect(() => new SecretGuardVault(root, Buffer.alloc(32, 8).toString("base64"))).toThrow("Unable to decrypt");
  });
});

describe("Secret Guard workspace paths", () => {
  test("rejects traversal and symlink escapes", () => {
    const root = workspace();
    const outside = workspace();
    writeFileSync(join(outside, "secret.txt"), "secret");
    symlinkSync(outside, join(root, "outside-link"), process.platform === "win32" ? "junction" : "dir");

    expect(() => resolveWorkspacePath(root, "../secret.txt")).toThrow("outside workspace");
    expect(() => resolveWorkspacePath(root, "outside-link/secret.txt")).toThrow("outside workspace");
  });

  test("allows a contained path whose final directory exists", () => {
    const root = workspace();
    mkdirSync(join(root, "config"));
    expect(resolveWorkspacePath(root, "config/app.env")).toBe(join(root, "config", "app.env"));
  });
});
