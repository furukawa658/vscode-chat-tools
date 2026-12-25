import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { strFromU8, unzipSync } from "fflate";

const vsixPath = process.argv[2];
const target = process.argv[3] ?? "win32-x64";
if (!vsixPath) throw new Error("Usage: node scripts/verify-agent-guard-vsix.mjs <vsix> <target>");

const runtimeByTarget = {
  "win32-x64": "win-x64",
  "linux-x64": "linux-x64",
  "linux-arm64": "linux-arm64",
  "darwin-x64": "osx-x64",
  "darwin-arm64": "osx-arm64",
};
const binaryByTarget = {
  "win32-x64": "shintoghi-win32-x64.exe",
  "linux-x64": "shintoghi-linux-x64",
  "linux-arm64": "shintoghi-linux-arm64",
  "darwin-x64": "shintoghi-darwin-x64",
  "darwin-arm64": "shintoghi-darwin-arm64",
};
const runtime = runtimeByTarget[target];
const expectedBinary = binaryByTarget[target];
assert.ok(runtime && expectedBinary, `Unsupported target: ${target}`);

const files = unzipSync(await readFile(path.resolve(vsixPath)));
const names = new Set(Object.keys(files));
const required = [
  "extension/package.json",
  "extension/changelog.md",
  "extension/THIRD-PARTY-NOTICES.txt",
  "extension/dist/extension.js",
  "extension/bin/",
  `extension/server/${runtime}/`,
  "extension/vendor/contexttrim/extension.cjs",
  "extension/vendor/contexttrim/package.json",
  "extension/vendor/contexttrim/LICENSE.txt",
  "extension/vendor/contexttrim/THIRD-PARTY-NOTICES.txt",
  "extension/vendor/think-xray/extension.cjs",
  "extension/vendor/think-xray/mcp.cjs",
  "extension/vendor/think-xray/LICENSE.txt",
  "extension/vendor/hyogi/extension.cjs",
  "extension/vendor/hyogi/mcp-server.cjs",
  "extension/vendor/hyogi/LICENSE.txt",
  "extension/dist/boundary-guard-mcp-server.js",
  "extension/dist/secret-guard-mcp-server.js",
  "extension/dist/copilot-hook.cjs",
  "extension/dist/context-guard-mcp-proxy.cjs",
  "extension/dist/issue-readiness-mcp-server.js",
  "extension/dist/issue-readiness-hook.cjs",
  "extension/media/agent-guardians-demo.gif",
  "extension/package.nls.json",
  "extension/package.nls.ja.json",
];
for (const expected of required) {
  assert.ok([...names].some((name) => expected.endsWith("/") ? name.startsWith(expected) : name === expected), `Missing VSIX entry: ${expected}`);
}

const manifest = JSON.parse(strFromU8(files["extension/package.json"]));
assert.equal(manifest.name, "shintoghi");
assert.equal(manifest.publisher, "ShunsukeF");
assert.equal(manifest.version, "2.2.0");
assert.equal(manifest.extensionPack, undefined);
assert.equal(manifest.displayName, "Agent Guardians: AI Guardrails, Context & Testing");
assert.equal(manifest.contributes.languageModelTools, undefined);
const baseLocalization = JSON.parse(strFromU8(files["extension/package.nls.json"]));
assert.equal(baseLocalization.displayName, "Agent Guardians: Secret & Safety Guardrails for AI Agents");
const contextTrimManifest = JSON.parse(strFromU8(files["extension/vendor/contexttrim/package.json"]));
assert.equal(contextTrimManifest.version, "2.0.3");

const providerIds = new Set(manifest.contributes.mcpServerDefinitionProviders.map((provider) => provider.id));
for (const providerId of ["agent-guardians.code", "agent-guardians.boundary", "agent-guardians.context", "agent-guardians.secret", "agent-guardians.reasoning", "agent-guardians.decision", "agent-guardians.issue"]) {
  assert.ok(providerIds.has(providerId), `Missing integrated provider: ${providerId}`);
}

for (const otherRuntime of new Set(Object.values(runtimeByTarget))) {
  if (otherRuntime === runtime) continue;
  assert.equal([...names].some((name) => name.startsWith(`extension/server/${otherRuntime}/`)), false, `VSIX leaked ${otherRuntime} into ${target}`);
}
for (const otherBinary of new Set(Object.values(binaryByTarget))) {
  if (otherBinary === expectedBinary) continue;
  assert.equal(names.has(`extension/bin/${otherBinary}`), false, `VSIX leaked ${otherBinary} into ${target}`);
}
assert.equal(names.has(`extension/bin/${expectedBinary}`), true, `Missing ${expectedBinary}`);
assert.equal([...names].some((name) => name.endsWith(".pdb")), false, "VSIX must not contain debug symbols");

console.log(JSON.stringify({
  vsixPath,
  target,
  version: manifest.version,
  integratedProviders: [...providerIds],
  localizedName: baseLocalization.displayName,
  entries: names.size,
}));
