import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dir, "..");
const extensionRoot = join(root, "extensions", "shintoghi");
const manifest = JSON.parse(readFileSync(join(root, "extensions", "shintoghi", "package.json"), "utf8"));
const contextTrimManifest = JSON.parse(readFileSync(join(extensionRoot, "vendor", "contexttrim", "package.json"), "utf8"));
const extensionSource = readFileSync(join(root, "src", "shintoghi", "extension-rust.ts"), "utf8");
const agentGuardSource = readFileSync(join(root, "src", "shintoghi", "agent-guard.ts"), "utf8");

const guardianCommands = [
  "agentGuardians.code.scanDocument",
  "agentGuardians.code.scanFolder",
  "agentGuardians.code.copyLastResult",
  "agentGuardians.code.toggleEnabled",
  "agentGuardians.boundary.scanDocument",
  "agentGuardians.boundary.scanWorkspace",
  "agentGuardians.boundary.verifyFourTier",
  "agentGuardians.boundary.runFocusedTest",
  "agentGuardians.secret.toggleGhostMask",
  "agentGuardians.secret.auditWorkspace",
  "agentGuardians.secret.purgeVault",
];

const guardianTools = [
  "reasoning_anchor",
  "reasoning_hypothesize",
  "reasoning_record_event",
  "reasoning_scan",
  "reasoning_checkpoint",
  "decision_review",
];

describe("Agent Guardians package contract", () => {
  test("preserves only the Marketplace identity and exposes the new brand", () => {
    expect(manifest.name).toBe("shintoghi");
    expect(manifest.publisher).toBe("ShunsukeF");
    expect(manifest.main).toBe("./dist/extension.js");
    expect(manifest.displayName).toBe("Agent Guardians");
    expect(contextTrimManifest.version).toBe("2.0.3");
    for (const command of guardianCommands) {
      expect(manifest.contributes.commands.map((item: { command: string }) => item.command)).toContain(command);
    }
    for (const key of ["enabled", "targetExtensions", "minReferenceFiles"]) {
      expect(manifest.contributes.configuration.properties[`agentGuardians.code.${key}`]).toBeDefined();
    }
    expect(manifest.contributes.configuration.properties["agentGuardians.secret.commandExecution.enabled"].default).toBe(false);
  });

  test("provides one install entry for all six Guardians", () => {
    const commands = manifest.contributes.commands.map((item: { command: string }) => item.command);
    const tools = manifest.contributes.languageModelTools.map((tool: { name: string }) => tool.name);
    const providers = manifest.contributes.mcpServerDefinitionProviders.map((provider: { id: string }) => provider.id);
    for (const command of guardianCommands) expect(commands).toContain(command);
    for (const tool of guardianTools) expect(tools).toContain(tool);
    for (const provider of ["agent-guardians.code", "agent-guardians.boundary", "agent-guardians.context", "agent-guardians.secret", "agent-guardians.reasoning", "agent-guardians.decision"]) {
      expect(providers).toContain(provider);
    }
  });

  test("activates all integrated modules from the Agent Guardians extension host", () => {
    expect(extensionSource).toContain("activateAgentGuard(context)");
    expect(agentGuardSource).toContain("activateContextGuard");
    expect(agentGuardSource).toContain("activateReasoningGuard");
    expect(agentGuardSource).toContain("activateDecisionGuard");
    expect(agentGuardSource).toContain("activateSecretGuardModule");
    expect(agentGuardSource).toContain("activateBoundaryGuardModule");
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
    const build = readFileSync(join(root, "build.ts"), "utf8");
    expect(build).toContain("boundary-guard-mcp-server.js");
    expect(build).toContain("secret-guard-mcp-server.js");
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
      expect(text).toContain("Agent Guardians");
      expect(text).toContain("ShunsukeF.shintoghi");
      expect(text).toContain("Secret Guard");
      expect(text).toContain("Code Guard");
      expect(text).toContain("Boundary Guard");
      expect(text).toContain("Context Guard");
      expect(text).toContain("Reasoning Guard");
      expect(text).toContain("Decision Guard");
      expect(text).not.toMatch(/Shintoghi|Kagi|Hyogi|THINK-X-RAY|ContextTrim/);
      expect(text).not.toMatch(/ext install ShunsukeF\.(?:inazuma-pwsh|think-xray|hyogi|kagi-secret-guard|agent-guard-pack)/);
    }
    expect(ci).toContain("stage-agent-guard-runtime.mjs linux-x64");
    expect(ci).toContain("verify-agent-guard-vsix.mjs");
    expect(publish).toContain("for target in win32-x64 linux-x64 linux-arm64 darwin-x64 darwin-arm64");
    expect(publish).toContain("verify-agent-guard-vsix.mjs");
    expect(publish).toContain("retired-standalone");
    expect(publish).toContain("publish-prebuilt");
    expect(publish).toContain("artifact_run_id");
    expect(publish).toContain("run-id: ${{ inputs.artifact_run_id }}");
    expect(publish).toContain("Build Agent Guardians TypeScript bundle");
    expect(publish).toContain("Test Agent Guardians package");
    expect(publish).toContain("tests/shintoghi-agent-guard-package.test.ts");
    expect(publish).toContain("tests/shintoghi-agent-guard-activation.test.ts");
    expect(publish).toContain("tests/shintoghi-runtime.test.ts");
    expect(publish).toContain("inputs.extension != 'publish-prebuilt'");
    const retirementSkips = publish.match(/if: \$\{\{ inputs\.extension != 'retired-standalone' \}\}/g) ?? [];
    expect(retirementSkips.length).toBeGreaterThanOrEqual(3);
    expect(publish).toContain("if: ${{ (inputs.extension == 'shintoghi' || inputs.extension == 'publish-prebuilt' || inputs.extension == 'all') }}");
    expect(publish).toContain("if: ${{ (inputs.extension == 'ja-biz-lint' || inputs.extension == 'all') }}");
    expect(publish).toContain("if: ${{ (inputs.extension == 'fastmd' || inputs.extension == 'all') }}");
    for (const extensionId of [
      "ShunsukeF.kagi-secret-guard",
      "ShunsukeF.inazuma-pwsh",
      "ShunsukeF.think-xray",
      "ShunsukeF.hyogi",
    ]) {
      expect(publish).toContain(extensionId);
    }
    expect(publish).toContain('vsce unpublish "$extension_id" --force');
    expect(publish.indexOf("vsce unpublish")).toBeGreaterThan(publish.indexOf("vsce publish --no-dependencies --skip-license --packagePath"));
  });
});
