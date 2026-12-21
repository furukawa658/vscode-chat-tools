import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dir, "..", "extensions", "chizu");
const manifest = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
const englishReadme = readFileSync(join(root, "README.md"), "utf8");
const japaneseReadme = readFileSync(join(root, "README.ja.md"), "utf8");
const extensionSource = readFileSync(join(import.meta.dir, "..", "src", "chizu", "extension.ts"), "utf8");
const serverSource = readFileSync(join(import.meta.dir, "..", "src", "chizu", "server.ts"), "utf8");

describe("RepoMap MCP package metadata", () => {
  test("rebrands visible metadata while retaining the stable extension identifier", () => {
    expect(`${manifest.publisher}.${manifest.name}`).toBe("ShunsukeF.chizu-mcp");
    expect(manifest.displayName).toBe("RepoMap MCP - AST Map & Impact Tracing");
    expect(manifest.contributes.mcpServerDefinitionProviders[0]).toEqual({
      id: "shunsukef.chizu-mcp",
      label: "RepoMap MCP",
    });
    expect(manifest.keywords).toContain("repomap");
  });

  test("keeps runtime versions aligned with the extension manifest", () => {
    expect(serverSource).toContain(`version: "${manifest.version}"`);
    expect(extensionSource).toContain("context.extension.packageJSON.version");
    expect(extensionSource + serverSource).not.toContain('version: "0.1.10"');
  });

  test("contributes setup, status, and token savings commands", () => {
    expect(manifest.contributes.commands.map((command: { command: string }) => command.command).sort()).toEqual([
      "chizu.initializeAgentInstructions",
      "chizu.showStatus",
      "chizu.showTokenSavingsMenu",
    ]);
    expect(manifest.contributes.configuration.properties["chizu.allowEdits"].default).toBe(false);
  });

  test("keeps English and Japanese Marketplace facts aligned", () => {
    for (const readme of [englishReadme, japaneseReadme]) {
      expect(readme).toContain("RepoMap MCP");
      expect(readme).toContain("ShunsukeF.chizu-mcp");
      expect(readme).toContain("RepoMap MCP: Initialize Agent Instructions");
      expect(readme).toContain("chizu_get_project_tree");
      expect(readme).toContain("chizu.allowEdits");
      expect(readme).toContain("https://raw.githubusercontent.com/furukawa658/vscode-chat-tools/main/extensions/chizu/media/readme/chizu-mcp-demo.gif");
    }
    expect(englishReadme).toContain("directional figures, not model-billed token counts");
    expect(japaneseReadme).toContain("モデル事業者の請求トークン数とは異なる");
    expect(englishReadme + japaneseReadme).not.toContain("94%");
  });
});
