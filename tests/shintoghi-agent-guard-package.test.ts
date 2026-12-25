import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dir, "..");
const extensionRoot = join(root, "extensions", "shintoghi");
const manifest = JSON.parse(readFileSync(join(root, "extensions", "shintoghi", "package.json"), "utf8"));
const localization = JSON.parse(readFileSync(join(root, "extensions", "shintoghi", "package.nls.json"), "utf8"));
const contextTrimManifest = JSON.parse(readFileSync(join(extensionRoot, "vendor", "contexttrim", "package.json"), "utf8"));
const extensionSource = readFileSync(join(root, "src", "shintoghi", "extension-rust.ts"), "utf8");
const agentGuardSource = readFileSync(join(root, "src", "shintoghi", "agent-guard.ts"), "utf8");

const guardianCommands = [
  "agentGuardians.installCopilotHooks",
  "agentGuardians.uninstallCopilotHooks",
  "agentGuardians.showDefenseReport",
  "agentGuardians.exportDefenseReport",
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

describe("Agent Guardians package contract", () => {
  test("preserves only the Marketplace identity and exposes the new brand", () => {
    expect(manifest.name).toBe("shintoghi");
    expect(manifest.publisher).toBe("ShunsukeF");
    expect(manifest.main).toBe("./dist/extension.js");
    expect(manifest.displayName).toBe("Agent Guardians: AI Guardrails, Context & Testing");
    expect(localization.displayName).toBe("Agent Guardians: Secret & Safety Guardrails for AI Agents");
    expect(localization.description).toBe("Stop your coding agent from leaking secrets and looping on failures.");
    expect(manifest.keywords).toEqual(expect.arrayContaining(["guardrails", "secret-redaction", "dotenv", "agent-loop", "github-copilot"]));
    expect(contextTrimManifest.version).toBe("2.0.3");
    for (const command of guardianCommands) {
      expect(manifest.contributes.commands.map((item: { command: string }) => item.command)).toContain(command);
    }
    for (const key of ["enabled", "targetExtensions", "minReferenceFiles"]) {
      expect(manifest.contributes.configuration.properties[`agentGuardians.code.${key}`]).toBeDefined();
    }
    expect(manifest.contributes.configuration.properties["agentGuardians.secret.commandExecution.enabled"].default).toBe(false);
  });

  test("provides one MCP install entry for all seven Guardians without duplicate language model tools", () => {
    const commands = manifest.contributes.commands.map((item: { command: string }) => item.command);
    const providers = manifest.contributes.mcpServerDefinitionProviders.map((provider: { id: string }) => provider.id);
    expect(manifest.contributes.languageModelTools).toBeUndefined();
    for (const command of guardianCommands) expect(commands).toContain(command);
    for (const provider of ["agent-guardians.code", "agent-guardians.boundary", "agent-guardians.context", "agent-guardians.secret", "agent-guardians.reasoning", "agent-guardians.decision", "agent-guardians.issue"]) {
      expect(providers).toContain(provider);
    }
    const reasoning = readFileSync(join(extensionRoot, "vendor", "think-xray", "extension.cjs"), "utf8");
    const decision = readFileSync(join(extensionRoot, "vendor", "hyogi", "extension.cjs"), "utf8");
    expect(reasoning).toContain("if (!process.env.AGENT_GUARDIANS_UNIFIED_STATUS)");
    expect(decision).toContain("if (process.env.AGENT_GUARDIANS_UNIFIED_STATUS) return");
  });

  test("activates all integrated modules from the Agent Guardians extension host", () => {
    expect(extensionSource).toContain("activateAgentGuard(context)");
    expect(agentGuardSource).toContain("activateContextGuard");
    expect(agentGuardSource).toContain("activateReasoningGuard");
    expect(agentGuardSource).toContain("activateDecisionGuard");
    expect(agentGuardSource).toContain("activateSecretGuardModule");
    expect(agentGuardSource).toContain("activateBoundaryGuardModule");
    expect(agentGuardSource).toContain("activateIssueReadinessModule");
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
      "dist/copilot-hook.cjs",
      "dist/context-guard-mcp-proxy.cjs",
      "dist/issue-readiness-mcp-server.js",
      "dist/issue-readiness-hook.cjs",
      "media/agent-guardians-demo.gif",
      "package.nls.json",
      "package.nls.ja.json",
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
      expect(text).toContain("Issue Readiness Guard");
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

    const pluginManifest = JSON.parse(readFileSync(join(root, "plugins", "agent-guardians", "plugin.json"), "utf8"));
    const pluginHooks = JSON.parse(readFileSync(join(root, "plugins", "agent-guardians", "com.github.copilot", "hooks", "hooks.json"), "utf8"));
    const marketplace = JSON.parse(readFileSync(join(root, ".claude-plugin", "marketplace.json"), "utf8"));
    expect(pluginManifest.name).toBe("agent-guardians");
    expect(pluginHooks.hooks.preToolUse[0].command).toContain("${PLUGIN_ROOT}/scripts/copilot-hook.cjs");
    expect(pluginHooks.hooks.postToolUse).toHaveLength(1);
    expect(marketplace.plugins[0].source).toBe("./plugins/agent-guardians");
    expect(existsSync(join(root, "plugins", "agent-guardians", "scripts", "copilot-hook.cjs"))).toBe(true);
    expect(readFileSync(join(extensionRoot, "README.md"), "utf8")).toContain("media/agent-guardians-demo.gif");
  });
});
