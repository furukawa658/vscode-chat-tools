import { copyFileSync, mkdirSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join } from "node:path";

const manifest = join("extensions", "ja-biz-lint", "rust-core", "Cargo.toml");
const release = spawnSync("cargo", ["build", "--release", "--manifest-path", manifest], {
  stdio: "inherit",
  shell: process.platform === "win32",
});
if (release.status !== 0) process.exit(release.status ?? 1);

const executable = process.platform === "win32" ? "ja-biz-lint.exe" : "ja-biz-lint";
const source = join("extensions", "ja-biz-lint", "rust-core", "target", "release", executable);
const outputDirectory = join("extensions", "ja-biz-lint", "bin");
const platform = process.platform === "win32" ? "win32" : process.platform === "darwin" ? "darwin" : "linux";
const suffix = process.platform === "win32" ? ".exe" : "";
const target = join(outputDirectory, `ja-biz-lint-${platform}-${process.arch}${suffix}`);
mkdirSync(outputDirectory, { recursive: true });
copyFileSync(source, target);
console.log(`copied ${target}`);
