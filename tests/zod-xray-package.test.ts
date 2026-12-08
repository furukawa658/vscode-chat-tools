import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dir, "..");
const manifest = JSON.parse(readFileSync(join(root, "extensions", "zod-xray", "package.json"), "utf8"));
const pack = JSON.parse(readFileSync(join(root, "extensions", "pack", "package.json"), "utf8"));
const extensionSource = readFileSync(join(root, "src", "zod-xray", "extension.ts"), "utf8");
const serverSource = readFileSync(join(root, "src", "zod-xray", "mcp-server.ts"), "utf8");
const build = readFileSync(join(root, "build.ts"), "utf8");
const publish = readFileSync(join(root, ".github", "workflows", "publish.yml"), "utf8");

describe("ZOD-X-RAY package contract", () => {
  test("Marketplace metadata and requested metal icon are publishable", () => {
    expect(manifest.name).toBe("zod-xray");
    expect(manifest.publisher).toBe("ShunsukeF");
    expect(manifest.icon).toBe("icon.png");
    expect(existsSync(join(root, "extensions", "zod-xray", "icon.png"))).toBe(true);
    expect(manifest.categories).toEqual(expect.arrayContaining(["Linters", "AI"]));
    expect(manifest.keywords).toEqual(expect.arrayContaining(["zod", "typescript", "mcp", "structured-outputs", "self-healing"]));
  });

  test("VS Code, Language Model, MCP, pack, build, and publish wiring are complete", () => {
    const toolNames = manifest.contributes.languageModelTools.map((tool: { name: string }) => tool.name);
    expect(toolNames).toEqual(["zod_scan", "zod_heal", "zod_preview", "zod_fuzz", "zod_compile_llm_schema", "zod_slice"]);
    expect(manifest.contributes.mcpServerDefinitionProviders[0].id).toBe("shunsukef.zod-xray-mcp");
    expect(extensionSource).toContain('registerMcpServerDefinitionProvider("shunsukef.zod-xray-mcp"');
    expect(serverSource).toContain('server.registerTool("zod_scan"');
    expect(serverSource).toContain('server.registerTool("zod_compile_llm_schema"');
    expect(pack.extensionPack).toContain("ShunsukeF.zod-xray");
    expect(build).toContain('["zod-xray", "src/zod-xray/extension.ts"]');
    expect(publish).toContain("- zod-xray");
    expect(publish).toContain('targets="tsugi ne-memory eien makaseru shintoghi yubisashi zod-xray');
  });

  test("README describes the implemented rules and tool names without unsupported core claims", () => {
    const readme = readFileSync(join(root, "extensions", "zod-xray", "README.md"), "utf8");
    expect(readme).toContain("ZOD-001");
    expect(readme).toContain("ZOD-011");
    expect(readme).toContain("zod_compile_llm_schema");
    expect(readme).not.toContain("@xray/core");
  });
});
