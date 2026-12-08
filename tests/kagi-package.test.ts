import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dir, "..");
const extension = join(root, "extensions", "kagi");

describe("Kagi Marketplace package", () => {
  test("publishes verified extension identity and guarded commands", () => {
    const manifest = JSON.parse(readFileSync(join(extension, "package.json"), "utf8"));
    expect(manifest.name).toBe("kagi-secret-guard");
    expect(manifest.publisher).toBe("ShunsukeF");
    expect(manifest.icon).toBe("icon.png");
    expect(manifest.categories).toEqual(expect.arrayContaining(["AI", "Other"]));
    expect(manifest.contributes.mcpServerDefinitionProviders[0].id).toBe("shunsukef.kagi-secret-guard-mcp");
    expect(manifest.contributes.commands.map((command: { command: string }) => command.command)).toEqual(expect.arrayContaining([
      "kagi.toggleGhostMask",
      "kagi.auditWorkspace",
      "kagi.purgeVault",
    ]));
    expect(manifest.contributes.configuration.properties["kagi.commandExecution.enabled"].default).toBe(false);
    expect(manifest.contributes.configuration.properties["kagi.commandExecution.allowlist"].default).toEqual([]);
  });

  test("ships a square PNG icon generated from the supplied source", () => {
    const icon = readFileSync(join(extension, "icon.png"));
    expect(icon.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
    const width = icon.readUInt32BE(16);
    const height = icon.readUInt32BE(20);
    expect(width).toBe(height);
    expect(width).toBeGreaterThanOrEqual(128);
  });

  test("documents implemented tools, encrypted storage, and command execution limits", () => {
    const english = readFileSync(join(extension, "README.md"), "utf8");
    const japanese = readFileSync(join(extension, "README.ja.md"), "utf8");
    for (const tool of ["kagi_read_file", "kagi_write_file", "kagi_exec_command", "kagi_audit_workspace"]) {
      expect(english).toContain(tool);
      expect(japanese).toContain(tool);
    }
    expect(english).toContain("AES-256-GCM");
    expect(english).toContain("disabled by default");
    expect(english).not.toContain("Zero External Dependencies");
    expect(english).not.toContain("100% Local");
    expect(japanese).toContain("既定では無効");
  });

  test("wires build, CI packaging, and manual publishing", () => {
    const build = readFileSync(join(root, "build.ts"), "utf8");
    const ci = readFileSync(join(root, ".github", "workflows", "ci.yml"), "utf8");
    const publish = readFileSync(join(root, ".github", "workflows", "publish.yml"), "utf8");
    expect(build).toContain('["kagi", "src/kagi/extension.ts"]');
    expect(build).toContain('entryPoints: ["src/kagi/mcp-server.ts"]');
    expect(ci).toContain("kagi ");
    expect(publish).toContain("- kagi");
    expect(publish).toContain("targets=\"tsugi");
  });

  test("keeps source and vault material outside the VSIX", () => {
    const ignore = readFileSync(join(extension, ".vscodeignore"), "utf8");
    expect(ignore).toContain("src/**");
    expect(ignore).toContain("kagi.vault.enc");
    expect(existsSync(join(extension, "CHANGELOG.md"))).toBe(true);
    expect(existsSync(join(root, "LICENSE"))).toBe(true);
  });
});
