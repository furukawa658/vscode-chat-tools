import { copyFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { build } from "esbuild";

const root = join(import.meta.dir, "..");
const source = join(root, "src", "block-move");
const dist = join(root, "extensions", "block-move", "dist");

export async function buildBlockMove(): Promise<void> {
  mkdirSync(dist, { recursive: true });
  await build({
    entryPoints: [join(source, "webview.ts")],
    bundle: true,
    platform: "browser",
    format: "esm",
    target: "es2022",
    outfile: join(dist, "webview.js"),
    minify: true,
    legalComments: "none",
  });
  copyFileSync(join(source, "webview.css"), join(dist, "webview.css"));
  console.log("built block-move webview");
}

if (import.meta.main) await buildBlockMove();
