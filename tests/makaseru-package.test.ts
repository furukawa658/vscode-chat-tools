import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dir, "..");

describe("Makaseru Marketplace package", () => {
  test("keeps extension, provider, server, and changelog on 0.3.6", () => {
    const extensionPackage = JSON.parse(readFileSync(join(root, "extensions", "makaseru", "package.json"), "utf8")) as {
      version: string;
      keywords: string[];
    };
    const extension = readFileSync(join(root, "src", "makaseru", "extension.ts"), "utf8");
    const server = readFileSync(join(root, "src", "makaseru", "server.ts"), "utf8");
    const changelog = readFileSync(join(root, "extensions", "makaseru", "CHANGELOG.md"), "utf8");

    expect(extensionPackage.version).toBe("0.3.6");
    expect(extension).toContain('"0.3.6"');
    expect(server).toContain('version: "0.3.6"');
    expect(changelog).toContain("## 0.3.6");
    expect(extensionPackage.keywords).toEqual(expect.arrayContaining(["task-planning", "scope-control", "copilot-agent"]));
  });

  test("registers one routed provider for all workspace roots", () => {
    const extension = readFileSync(join(root, "src", "makaseru", "extension.ts"), "utf8");

    expect(extension).toContain("return [new Definition(");
    expect(extension).not.toContain("return databases.map");
    expect(extension).toContain('[serverPath, "--storage", storagePath, ...workspaceRoots.flatMap');
  });

  test("documents all release capabilities in the Marketplace README", () => {
    const readme = readFileSync(join(root, "extensions", "makaseru", "README.md"), "utf8");
    expect(readme).toContain("Initialize Copilot Agent Rules");
    expect(readme).toContain("makaseru_submit_plan");
    expect(readme).toContain("makaseru_create_qualification_suite");
  });
});
