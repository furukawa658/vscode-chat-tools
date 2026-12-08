import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { binaryFileName } from "../src/ja-biz-lint/runtime";

const extensionRoot = join(import.meta.dir, "..", "extensions", "ja-biz-lint");

describe("JA Biz Lint MCP extension", () => {
  test("platform binary names follow the release matrix", () => {
    expect(binaryFileName("win32", "x64")).toBe("ja-biz-lint-win32-x64.exe");
    expect(binaryFileName("linux", "arm64")).toBe("ja-biz-lint-linux-arm64");
    expect(binaryFileName("darwin", "x64")).toBe("ja-biz-lint-darwin-x64");
  });

  test("Marketplace metadata exposes MCP provider only", async () => {
    const manifest = await Bun.file(join(extensionRoot, "package.json")).json();
    expect(manifest.version).toBe("0.3.0");
    expect(manifest.contributes.mcpServerDefinitionProviders[0].id).toBe("shunsukef.ja-biz-lint");
    expect(manifest.contributes.commands).toBeUndefined();
    expect(manifest.contributes.configuration).toBeUndefined();
  });

  test("extension passes roots as env and cwd", async () => {
    const source = await Bun.file(join(import.meta.dir, "..", "src", "ja-biz-lint", "extension.ts")).text();
    expect(source).toContain("JA_BIZ_LINT_ROOTS");
    expect(source).toContain("onDidChangeMcpServerDefinitions");
    expect(source).toContain("workspaceFolders[0].uri.fsPath");
  });

  test("Rust binary is built and present", async () => {
    const platform = process.platform === "win32" ? "win32" : process.platform === "darwin" ? "darwin" : "linux";
    const suffix = process.platform === "win32" ? ".exe" : "";
    const binary = join(extensionRoot, "bin", `ja-biz-lint-${platform}-${process.arch}${suffix}`);
    expect(await Bun.file(binary).size).toBeGreaterThan(0);
  });

  test("MCP bridge source and Node MCP server are absent", async () => {
    expect(await Bun.file(join(import.meta.dir, "..", "src", "ja-biz-lint", "mcp-server.ts")).exists()).toBe(false);
  });
});
