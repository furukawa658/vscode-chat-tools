import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dir, "..");
const extensionRoot = join(root, "extensions", "shintoghi");
const manifest = JSON.parse(readFileSync(join(root, "extensions", "shintoghi", "package.json"), "utf8"));
const contextTrimManifest = JSON.parse(readFileSync(join(extensionRoot, "vendor", "contexttrim", "package.json"), "utf8"));
const extensionSource = readFileSync(join(root, "src", "shintoghi", "extension-rust.ts"), "utf8");
const agentGuardSource = readFileSync(join(root, "src", "shintoghi", "agent-guard.ts"), "utf8");

const legacyCommands = [
  "shintoghi.scanDocument",
  "shintoghi.scanFolder",
  "shintoghi.copyLastResult",
  "shintoghi.toggleEnabled",
];

const integratedCommands = [
  "inazumaPwsh.setupAgentInstructions",
  "inazumaPwsh.showSavings",
  "inazumaPwsh.selectExecutionGateMode",
  "inazumaPwsh.resetExecutionGate",
  "thinkXray.scan",
  "thinkXray.checkpoint",
  "thinkXray.copyAiReport",
  "thinkXray.copyMcpConfig",
  "hyogi.openMonitor",
  "hyogi.initRules",
];

const integratedTools = [
  "thinkx_anchor",
  "thinkx_hypothesize",
  "thinkx_record_event",
  "thinkx_scan",
  "thinkx_checkpoint",
  "convene_ai_council",
];

describe("Shintoghi Agent Guard package contract", () => {
  test("preserves the installed Shintoghi identity and legacy surface", () => {
    expect(manifest.name).toBe("shintoghi");
    expect(manifest.publisher).toBe("ShunsukeF");
    expect(manifest.main).toBe("./dist/extension.js");
    expect(manifest.displayName).toContain("AGENT GUARD");
    expect(contextTrimManifest.version).toBe("2.0.3");
    for (const command of legacyCommands) {
      expect(manifest.contributes.commands.map((item: { command: string }) => item.command)).toContain(command);
    }
    for (const key of ["enabled", "targetExtensions", "minReferenceFiles"]) {
      expect(manifest.contributes.configuration.properties[`shintoghi.${key}`]).toBeDefined();
    }
  });

  test("provides one install entry for all Agent Guard capabilities", () => {
    const commands = manifest.contributes.commands.map((item: { command: string }) => item.command);
    const tools = manifest.contributes.languageModelTools.map((tool: { name: string }) => tool.name);
    const providers = manifest.contributes.mcpServerDefinitionProviders.map((provider: { id: string }) => provider.id);
    for (const command of integratedCommands) expect(commands).toContain(command);
    for (const tool of integratedTools) expect(tools).toContain(tool);
    for (const provider of ["inazuma-pwsh.server", "think-xray.local", "hyogi.local"]) {
      expect(providers).toContain(provider);
    }
  });

  test("activates all integrated modules from the Shintoghi extension host", () => {
    expect(extensionSource).toContain("activateAgentGuard(context)");
    expect(agentGuardSource).toContain("activateContextTrim");
    expect(agentGuardSource).toContain("activateThinkXray");
    expect(agentGuardSource).toContain("activateHyogi");
    expect(agentGuardSource).toContain("legacy extensions");
  });

  test("ships all integrated runtimes and their license notices", () => {
    for (const relativePath of [
      "vendor/contexttrim/extension.cjs",
      "vendor/contexttrim/THIRD-PARTY-NOTICES.txt",
      "vendor/think-xray/extension.cjs",
      "vendor/think-xray/mcp.cjs",
      "vendor/think-xray/LICENSE.txt",
      "vendor/hyogi/extension.cjs",
      "vendor/hyogi/mcp-server.cjs",
      "vendor/hyogi/LICENSE.txt",
      "THIRD-PARTY-NOTICES.txt",
      "CHANGELOG.md",
    ]) {
      expect(existsSync(join(extensionRoot, relativePath)), relativePath).toBe(true);
    }
    const ignore = readFileSync(join(root, ".gitignore"), "utf8");
    const staging = readFileSync(join(root, "scripts", "stage-agent-guard-runtime.mjs"), "utf8");
    expect(ignore).toContain("extensions/shintoghi/server");
    expect(staging).toContain("contexttrim-2.0.3-win32-x64.vsix");
    expect(staging).toContain("contexttrim-2.0.3-linux-x64.vsix");
  });

  test("documents one install and builds target-specific packages", () => {
    const english = readFileSync(join(extensionRoot, "README.md"), "utf8");
    const japanese = readFileSync(join(extensionRoot, "README.ja.md"), "utf8");
    const ci = readFileSync(join(root, ".github", "workflows", "ci.yml"), "utf8");
    const publish = readFileSync(join(root, ".github", "workflows", "publish.yml"), "utf8");
    for (const text of [english, japanese]) {
      expect(text).toContain("ShunsukeF.shintoghi");
      expect(text).toContain("ContextTrim");
      expect(text).toContain("THINK-X-RAY");
      expect(text).toContain("Hyogi");
      expect(text).not.toMatch(/ext install ShunsukeF\.(?:inazuma-pwsh|think-xray|hyogi|agent-guard-pack)/);
    }
    expect(ci).toContain("stage-agent-guard-runtime.mjs linux-x64");
    expect(ci).toContain("verify-agent-guard-vsix.mjs");
    expect(publish).toContain("for target in win32-x64 linux-x64 linux-arm64 darwin-x64 darwin-arm64");
    expect(publish).toContain("verify-agent-guard-vsix.mjs");
  });
});
