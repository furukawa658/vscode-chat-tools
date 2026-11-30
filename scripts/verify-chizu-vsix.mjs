import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const extensionDir = join(process.cwd(), "extensions", "chizu");
const vsixPath = process.argv[2]
  ? process.argv[2]
  : join(extensionDir, readdirSync(extensionDir).find((name) => name.endsWith(".vsix")) ?? "");
if (!vsixPath || !vsixPath.endsWith(".vsix")) throw new Error("Chizu VSIX was not found");

const contents = readFileSync(vsixPath);
const names = new Set();
for (let offset = 0; offset <= contents.length - 46;) {
  if (contents.readUInt32LE(offset) !== 0x02014b50) {
    offset += 1;
    continue;
  }
  const nameLength = contents.readUInt16LE(offset + 28);
  const extraLength = contents.readUInt16LE(offset + 30);
  const commentLength = contents.readUInt16LE(offset + 32);
  names.add(contents.subarray(offset + 46, offset + 46 + nameLength).toString("utf8"));
  offset += 46 + nameLength + extraLength + commentLength;
}

const required = [
  "extension/dist/extension.js",
  "extension/dist/mcp-server.js",
  "extension/dist/wasm/tree-sitter.wasm",
  "extension/dist/wasm/tree-sitter-typescript.wasm",
  "extension/dist/wasm/tree-sitter-tsx.wasm",
  "extension/dist/wasm/tree-sitter-javascript.wasm",
  "extension/dist/wasm/tree-sitter-python.wasm",
  "extension/dist/wasm/tree-sitter-c_sharp.wasm",
];
const missing = required.filter((name) => !names.has(name));
if (missing.length) throw new Error(`Chizu VSIX is missing: ${missing.join(", ")}`);
console.log("CHIZU_VSIX_OK");
