import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { ProjectTreeBuilder } from "../src/chizu/project";
import { AstCache } from "../src/chizu/cache";

const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function workspace(): string {
  const root = mkdtempSync(join(tmpdir(), "chizu-tree-"));
  dirs.push(root);
  mkdirSync(join(root, "src", "nested"), { recursive: true });
  mkdirSync(join(root, "src", "generated"), { recursive: true });
  writeFileSync(join(root, ".gitignore"), "*.log\ngenerated/\n", "utf8");
  writeFileSync(join(root, "src", ".gitignore"), "nested/ignored.ts\n", "utf8");
  writeFileSync(join(root, "src", "api.ts"), "export function run() {}\n", "utf8");
  writeFileSync(join(root, "src", "ignored.log"), "secret\n", "utf8");
  writeFileSync(join(root, "src", "nested", "ignored.ts"), "export function hidden() {}\n", "utf8");
  writeFileSync(join(root, "src", "nested", "kept.ts"), "export function kept() {}\n", "utf8");
  writeFileSync(join(root, "src", "generated", "output.ts"), "export function output() {}\n", "utf8");
  return root;
}

function astCache(): AstCache {
  return new AstCache({
    extract: async (filePath) => ({
      status: "ready",
      language: "typescript",
      hasSyntaxErrors: false,
      symbols: [{
        name: filePath.endsWith("api.ts") ? "run" : "kept",
        kind: "function",
        signature: "export function symbol()",
        startLine: 0,
        endLine: 0,
        startIndex: 0,
        endIndex: 1,
        children: [],
      }],
    }),
  });
}

describe("Chizu project tree", () => {
  test("applies nested .gitignore rules and folds symbols under files", async () => {
    const root = workspace();
    const builder = new ProjectTreeBuilder(root, astCache(), (filePath) => filePath.endsWith(".ts"));
    const result = await builder.build({ maxDepth: 6, maxFiles: 100, includeSymbols: true, symbolDepth: 2 });
    expect(result.fileCount).toBe(4);
    expect(result.files).toHaveLength(2);
    expect(result.tree).toContain("api.ts");
    expect(result.tree).toContain("[function] run");
    expect(result.tree).toContain("kept.ts");
    expect(result.tree).not.toContain("ignored.log");
    expect(result.tree).not.toContain("ignored.ts");
    expect(result.tree).not.toContain("generated");
  });

  test("truncates deterministically at maxFiles", async () => {
    const root = workspace();
    const builder = new ProjectTreeBuilder(root, astCache(), (filePath) => filePath.endsWith(".ts"));
    const result = await builder.build({ maxFiles: 1, includeSymbols: false });
    expect(result.fileCount).toBe(1);
    expect(result.truncated).toBe(true);
    expect(result.files).toHaveLength(1);
  });
});
