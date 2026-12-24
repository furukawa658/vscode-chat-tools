import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const manifest = JSON.parse(readFileSync(join(import.meta.dir, "..", "extensions", "yubisashi", "package.json"), "utf8"));
const extensionSource = readFileSync(join(import.meta.dir, "..", "src", "yubisashi", "extension.ts"), "utf8");
const serverSource = readFileSync(join(import.meta.dir, "..", "src", "yubisashi", "mcp-server.ts"), "utf8");
const pack = JSON.parse(readFileSync(join(import.meta.dir, "..", "extensions", "pack", "package.json"), "utf8"));

describe("Yubisashi package contract", () => {
  test("MCP・C#・限定実行を公開マニフェストへ登録する", () => {
    expect(manifest.version).toMatch(/^\d+\.\d+\.\d+$/);
    expect(manifest.displayName).toContain("Boundary Guard");
    expect(extensionSource).toContain("String(context.extension.packageJSON.version)");
    expect(serverSource).toContain(`version: "${manifest.version}"`);
    expect(manifest.activationEvents).toContain("onLanguage:csharp");
    expect(manifest.contributes.mcpServerDefinitionProviders[0].id).toBe("shunsukef.yubisashi-mcp");
    expect(manifest.contributes.commands.map((command: { command: string }) => command.command)).toEqual(expect.arrayContaining([
      "yubisashi.verifyFourTier",
      "yubisashi.runFocusedTest",
    ]));
  });

  test("Power PackがYubisashiとWazaを含み新しいVS Code要件を使う", () => {
    expect(pack.version).toMatch(/^\d+\.\d+\.\d+$/);
    expect(pack.extensionPack).toContain("ShunsukeF.yubisashi");
    expect(pack.extensionPack).toContain("ShunsukeF.ja-biz-lint");
    expect(pack.extensionPack).toContain("ShunsukeF.waza");
    expect(pack.engines.vscode).toBe("^1.105.0");
  });
});
