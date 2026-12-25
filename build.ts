import { build } from "esbuild";
import { copyFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { buildZig } from "./scripts/build-zig";
import { buildFastmd } from "./scripts/build-fastmd";
import { buildBlockMove } from "./scripts/build-block-move";
import "./scripts/build-shintoghi";
import "./scripts/build-mem-presser";
import "./scripts/build-ja-biz-lint";

buildZig();
await buildFastmd();
await buildBlockMove();
for (const [dir, entry] of [
  ["tsugi", "src/tsugi/extension.ts"],
  ["eien", "src/eien/extension.ts"],
  ["ne-memory", "src/ne/extension.ts"],
  ["makaseru", "src/makaseru/extension.ts"],
  ["shintoghi", "src/shintoghi/extension-rust.ts"],
  ["yubisashi", "src/yubisashi/extension.ts"],
  ["shitatame", "src/shitatame/extension.ts"],
  ["chizu", "src/chizu/extension.ts"],
  ["waza", "src/waza/extension.ts"],
  ["pack", "src/pack/extension.ts"],
  ["ja-biz-lint", "src/ja-biz-lint/extension.ts"],
  ["fastmd", "src/fastmd/extension.ts"],
  ["block-move", "src/block-move/extension.ts"],
  ["teraterm-mcp", "src/teraterm-mcp/extension.ts"],
]) {
  await build({
    entryPoints: [entry],
    bundle: true,
    platform: "node",
    format: "cjs",
    external: ["vscode"],
    outfile: `extensions/${dir}/dist/extension.js`,
    minify: true,
    ...(dir === "block-move" ? { mainFields: ["module", "main"] } : {}),
  });
  console.log(`built ${dir}`);
}

const shitatameDist = join("extensions", "shitatame", "dist");
const shitatameParsers = join(shitatameDist, "parsers");
mkdirSync(shitatameParsers, { recursive: true });
await build({ entryPoints: ["src/shitatame/server.ts"], bundle: true, platform: "node", format: "cjs", outfile: join(shitatameDist, "mcp-server.js"), minify: true });
for (const [source, destination] of [
  [join("node_modules", "web-tree-sitter", "tree-sitter.wasm"), "tree-sitter.wasm"],
  [join("node_modules", "tree-sitter-wasms", "out", "tree-sitter-c_sharp.wasm"), "tree-sitter-c_sharp.wasm"],
  [join("node_modules", "tree-sitter-wasms", "out", "tree-sitter-typescript.wasm"), "tree-sitter-typescript.wasm"],
  [join("node_modules", "tree-sitter-wasms", "out", "tree-sitter-tsx.wasm"), "tree-sitter-tsx.wasm"],
]) copyFileSync(source, join(shitatameParsers, destination));
console.log("built shitatame server and parsers");

const makaseruDist = join("extensions", "makaseru", "dist");
mkdirSync(makaseruDist, { recursive: true });
await build({ entryPoints: ["src/makaseru/server.ts"], bundle: true, platform: "node", format: "cjs", outfile: join(makaseruDist, "mcp-server.js"), minify: true });
copyFileSync(join("node_modules", "sql.js", "dist", "sql-wasm.wasm"), join(makaseruDist, "sql-wasm.wasm"));
console.log("built makaseru server");

const yubisashiDist = join("extensions", "yubisashi", "dist");
mkdirSync(yubisashiDist, { recursive: true });
await build({ entryPoints: ["src/yubisashi/mcp-server.ts"], bundle: true, platform: "node", format: "cjs", outfile: join(yubisashiDist, "mcp-server.js"), minify: true });
console.log("built yubisashi server");

await build({ entryPoints: ["src/yubisashi/mcp-server.ts"], bundle: true, platform: "node", format: "cjs", outfile: join("extensions", "shintoghi", "dist", "boundary-guard-mcp-server.js"), minify: true });
await build({ entryPoints: ["src/kagi/mcp-server.ts"], bundle: true, platform: "node", format: "cjs", outfile: join("extensions", "shintoghi", "dist", "secret-guard-mcp-server.js"), minify: true });
console.log("built Secret Guard server");
await build({ entryPoints: ["src/shintoghi/issue-readiness/mcp.ts"], bundle: true, platform: "node", format: "cjs", outfile: join("extensions", "shintoghi", "dist", "issue-readiness-mcp-server.js"), minify: true });
await build({ entryPoints: ["src/shintoghi/issue-readiness/hook.ts"], bundle: true, platform: "node", format: "cjs", outfile: join("extensions", "shintoghi", "dist", "issue-readiness-hook.cjs"), minify: true });
console.log("built Issue Readiness Guard server and hook");
await build({ entryPoints: ["src/shintoghi/hook-runner.ts"], bundle: true, platform: "node", format: "cjs", outfile: join("extensions", "shintoghi", "dist", "copilot-hook.cjs"), minify: true });
console.log("built Agent Guardians Copilot hook");
const agentGuardPluginScripts = join("plugins", "agent-guardians", "scripts");
mkdirSync(agentGuardPluginScripts, { recursive: true });
copyFileSync(join("extensions", "shintoghi", "dist", "copilot-hook.cjs"), join(agentGuardPluginScripts, "copilot-hook.cjs"));
await build({ entryPoints: ["src/shintoghi/context-mcp-proxy.ts"], bundle: true, platform: "node", format: "cjs", outfile: join("extensions", "shintoghi", "dist", "context-guard-mcp-proxy.cjs"), minify: true });
console.log("built Agent Guardians Context Guard MCP proxy");

const teratermDist = join("extensions", "teraterm-mcp", "dist");
mkdirSync(teratermDist, { recursive: true });
await build({ entryPoints: ["src/teraterm-mcp/mcp-server.ts"], bundle: true, platform: "node", format: "cjs", outfile: join(teratermDist, "mcp-server.js"), minify: true });
console.log("built teraterm-mcp server");

const chizuDist = join("extensions", "chizu", "dist");
const chizuWasm = join(chizuDist, "wasm");
mkdirSync(chizuWasm, { recursive: true });
await build({ entryPoints: ["src/chizu/server.ts"], bundle: true, platform: "node", format: "cjs", outfile: join(chizuDist, "mcp-server.js"), minify: true });
copyFileSync(join("node_modules", "web-tree-sitter", "tree-sitter.wasm"), join(chizuWasm, "tree-sitter.wasm"));
for (const wasm of ["tree-sitter-typescript.wasm", "tree-sitter-tsx.wasm", "tree-sitter-javascript.wasm", "tree-sitter-python.wasm", "tree-sitter-c_sharp.wasm"]) {
  copyFileSync(join("node_modules", "tree-sitter-wasms", "out", wasm), join(chizuWasm, wasm));
}
console.log("built chizu server and WASM parsers");
