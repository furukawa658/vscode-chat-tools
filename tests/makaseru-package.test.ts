import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dir, "..");

describe("TaskGate Marketplace package", () => {
  test("rebrands visible metadata to 0.4.0 without changing compatibility IDs", () => {
    const extensionPackage = JSON.parse(readFileSync(join(root, "extensions", "makaseru", "package.json"), "utf8")) as {
      name: string;
      displayName: string;
      version: string;
      keywords: string[];
      contributes: {
        mcpServerDefinitionProviders: Array<{ id: string; label: string }>;
        configuration: { properties: Record<string, unknown> };
        commands: Array<{ command: string; title: string }>;
      };
    };
    const extension = readFileSync(join(root, "src", "makaseru", "extension.ts"), "utf8");
    const server = readFileSync(join(root, "src", "makaseru", "server.ts"), "utf8");
    const changelog = readFileSync(join(root, "extensions", "makaseru", "CHANGELOG.md"), "utf8");

    expect(extensionPackage.name).toBe("makaseru-mcp");
    expect(extensionPackage.displayName).toContain("TaskGate");
    expect(extensionPackage.version).toBe("0.4.0");
    expect(extensionPackage.contributes.mcpServerDefinitionProviders[0]).toMatchObject({
      id: "shunsukef.makaseru-mcp",
      label: "TaskGate",
    });
    expect(extension).toContain('"0.4.0"');
    expect(server).toContain('version: "0.4.0"');
    expect(changelog).toContain("## 0.4.0");
    expect(extensionPackage.keywords).toEqual(expect.arrayContaining(["taskgate", "guardrails", "task-planning", "scope-control", "copilot-agent"]));
    expect(extensionPackage.contributes.configuration.properties).toHaveProperty(["makaseru.allowedCommands"]);
    expect(extensionPackage.contributes.configuration.properties).toHaveProperty(["taskgate.maxAutoRetries"]);
    expect(extensionPackage.contributes.configuration.properties).toHaveProperty(["taskgate.diagnosticsEnabled"]);
    expect(extensionPackage.contributes.commands).toEqual(expect.arrayContaining([
      expect.objectContaining({ command: "makaseru.showStatus", title: "TaskGate: Show Status" }),
      expect.objectContaining({ command: "makaseru.initAgentRules", title: "TaskGate: Initialize Copilot Agent Rules" }),
      expect.objectContaining({ command: "makaseru.showBoard", title: "TaskGate: Open Delegation Board" }),
    ]));
  });

  test("registers one routed provider for all workspace roots", () => {
    const extension = readFileSync(join(root, "src", "makaseru", "extension.ts"), "utf8");

    expect(extension).toContain("return [new Definition(");
    expect(extension).not.toContain("return databases.map");
    expect(extension).toContain('[serverPath, "--storage", storagePath, ...workspaceRoots.flatMap');
  });

  test("documents all release capabilities in the Marketplace README", () => {
    const readme = readFileSync(join(root, "extensions", "makaseru", "README.md"), "utf8");
    expect(readme).toContain("TaskGate Delegation Board");
    expect(readme).toContain("Qualification Leaderboard");
    expect(readme).toContain("VS Code Problems panel");
    expect(readme).toContain("taskgate.maxAutoRetries");
    expect(readme).toContain("Formerly Makaseru MCP");
    expect(readme).toContain("makaseru_submit_plan");
    expect(readme).toContain("makaseru_create_qualification_suite");
  });
});
