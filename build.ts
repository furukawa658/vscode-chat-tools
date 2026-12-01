import { Resvg } from "@resvg/resvg-js";
import { build } from "esbuild";
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { buildZig } from "./scripts/build-zig";
import { buildFastmd } from "./scripts/build-fastmd";
import "./scripts/build-shintoghi";

buildZig();
await buildFastmd();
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
  ["fastmd", "src/fastmd/extension.ts"],
]) {
  await build({ entryPoints: [entry], bundle: true, platform: "node", format: "cjs", external: ["vscode"], outfile: `extensions/${dir}/dist/extension.js`, minify: true });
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
for (const extension of ["shitatame", "shintoghi", "yubisashi", "ne-memory", "chizu", "waza", "fastmd", "pack"]) {
  const svg = readFileSync(join("extensions", extension, "icon.svg"), "utf8");
  const png = new Resvg(svg, { fitTo: { mode: "width", value: 256 } }).render().asPng();
  writeFileSync(join("extensions", extension, "icon.png"), png);
}
console.log("built shitatame server, parsers, and refreshed extension icons");

const makaseruDist = join("extensions", "makaseru", "dist");
mkdirSync(makaseruDist, { recursive: true });
await build({ entryPoints: ["src/makaseru/server.ts"], bundle: true, platform: "node", format: "cjs", outfile: join(makaseruDist, "mcp-server.js"), minify: true });
copyFileSync(join("node_modules", "sql.js", "dist", "sql-wasm.wasm"), join(makaseruDist, "sql-wasm.wasm"));
console.log("built makaseru server");

const yubisashiDist = join("extensions", "yubisashi", "dist");
mkdirSync(yubisashiDist, { recursive: true });
await build({ entryPoints: ["src/yubisashi/mcp-server.ts"], bundle: true, platform: "node", format: "cjs", outfile: join(yubisashiDist, "mcp-server.js"), minify: true });
console.log("built yubisashi server");

const chizuDist = join("extensions", "chizu", "dist");
const chizuWasm = join(chizuDist, "wasm");
mkdirSync(chizuWasm, { recursive: true });
await build({ entryPoints: ["src/chizu/server.ts"], bundle: true, platform: "node", format: "cjs", outfile: join(chizuDist, "mcp-server.js"), minify: true });
copyFileSync(join("node_modules", "web-tree-sitter", "tree-sitter.wasm"), join(chizuWasm, "tree-sitter.wasm"));
for (const wasm of ["tree-sitter-typescript.wasm", "tree-sitter-tsx.wasm", "tree-sitter-javascript.wasm", "tree-sitter-python.wasm", "tree-sitter-c_sharp.wasm"]) {
  copyFileSync(join("node_modules", "tree-sitter-wasms", "out", wasm), join(chizuWasm, wasm));
}
console.log("built chizu server and WASM parsers");
