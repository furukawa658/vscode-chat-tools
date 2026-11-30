import { Resvg } from "@resvg/resvg-js";
import { build } from "esbuild";
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { buildZig } from "./scripts/build-zig";

buildZig();
for (const [dir, src] of [["tsugi", "tsugi"], ["eien", "eien"], ["ne-memory", "ne"], ["makaseru", "makaseru"], ["yubisashi", "yubisashi"], ["shitatame", "shitatame"]]) {
  await build({ entryPoints: [`src/${src}/extension.ts`], bundle: true, platform: "node", format: "cjs", external: ["vscode"], outfile: `extensions/${dir}/dist/extension.js`, minify: true });
  console.log(`built ${dir}`);
}

const shitatameDist = join("extensions", "shitatame", "dist");
await build({ entryPoints: ["src/shitatame/server.ts"], bundle: true, platform: "node", format: "cjs", outfile: join(shitatameDist, "mcp-server.js"), minify: true });
const shitatameSvg = readFileSync(join("extensions", "shitatame", "icon.svg"), "utf8");
writeFileSync(join("extensions", "shitatame", "icon.png"), new Resvg(shitatameSvg, { fitTo: { mode: "width", value: 256 } }).render().asPng());
console.log("built shitatame server and icon");

const makaseruDist = join("extensions", "makaseru", "dist");
mkdirSync(makaseruDist, { recursive: true });
await build({ entryPoints: ["src/makaseru/server.ts"], bundle: true, platform: "node", format: "cjs", outfile: join(makaseruDist, "mcp-server.js"), minify: true });
copyFileSync(join("node_modules", "sql.js", "dist", "sql-wasm.wasm"), join(makaseruDist, "sql-wasm.wasm"));
console.log("built makaseru server");
