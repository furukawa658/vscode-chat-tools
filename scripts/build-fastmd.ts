import { copyFileSync, mkdirSync, rmSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { build } from "esbuild";

const root = join(import.meta.dir, "..");
const manifest = join(root, "extensions", "fastmd", "rust-core", "Cargo.toml");
const dist = join(root, "extensions", "fastmd", "dist");

export async function buildFastmd(): Promise<void> {
  const cargo = spawnSync("cargo", ["build", "--release", "--target", "wasm32-unknown-unknown", "--manifest-path", manifest], {
    cwd: root,
    stdio: "inherit",
  });
  if (cargo.status !== 0) throw new Error("Fastmd Rust WASM build failed.");

  for (const stalePath of [
    join(dist, "webview.js"),
    join(dist, "webview.css"),
    join(dist, "chunks"),
    join(dist, "wasm"),
  ]) rmSync(stalePath, { recursive: true, force: true });
  const wasmDirectory = join(dist, "wasm");
  mkdirSync(wasmDirectory, { recursive: true });
  copyFileSync(
    join(root, "extensions", "fastmd", "rust-core", "target", "wasm32-unknown-unknown", "release", "fastmd_core.wasm"),
    join(wasmDirectory, "fastmd_core.wasm"),
  );
  await build({
    entryPoints: [join(root, "src", "fastmd", "webview.ts")],
    bundle: true,
    platform: "browser",
    format: "esm",
    splitting: true,
    target: "es2022",
    outdir: dist,
    entryNames: "webview",
    chunkNames: "chunks/[name]-[hash]",
    minify: true,
    legalComments: "none",
  });
  copyFileSync(join(root, "src", "fastmd", "webview.css"), join(dist, "webview.css"));
  console.log("built fastmd Rust WASM and webview");
}

if (import.meta.main) await buildFastmd();
