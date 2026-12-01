import { build } from "esbuild";
import { copyFileSync, mkdirSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
const root = join("extensions", "mem-presser");
const nativeRoot = join(root, "rust-core");
const source = join(nativeRoot, "target", "release", "mem-presser.exe");
const destination = join(root, "bin", `mem-presser-win32-${process.arch}.exe`);
if (process.platform === "win32") {
  const result = spawnSync("cargo", ["build", "--release", "--manifest-path", join(nativeRoot, "Cargo.toml")], { stdio: "inherit", shell: true });
  if (result.status !== 0) process.exit(result.status ?? 1);
  mkdirSync(join(root, "bin"), { recursive: true }); copyFileSync(source, destination);
}
await build({ entryPoints: [join("src", "mem-presser", "extension.ts")], bundle: true, platform: "node", format: "cjs", external: ["vscode"], outfile: join(root, "dist", "extension.js"), minify: true });
console.log("built Mempressor extension");
