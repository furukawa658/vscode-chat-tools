import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { unzipSync } from "fflate";

const target = process.argv[2];
const assets = {
  "win32-x64": {
    name: "contexttrim-2.0.2-win32-x64.vsix",
    runtime: "win-x64",
    executable: "InazumaPwsh.exe",
    sha256: "78379c71f4bd7e87eb1b8303f7f69871cf751b6c21e859b4b291b4058da5a5ab",
  },
  "linux-x64": {
    name: "contexttrim-2.0.2-linux-x64.vsix",
    runtime: "linux-x64",
    executable: "InazumaPwsh",
    sha256: "f50d099d23ca555069b812539987769a63321b81d069b2ef1e24552d8edb38f5",
  },
  "linux-arm64": {
    name: "contexttrim-2.0.2-linux-arm64.vsix",
    runtime: "linux-arm64",
    executable: "InazumaPwsh",
    sha256: "52250af5c57a25a461396f90d7fdb95cf8aeb6b6cd2f93df9d43524d3d1a8e8a",
  },
  "darwin-x64": {
    name: "contexttrim-2.0.2-darwin-x64.vsix",
    runtime: "osx-x64",
    executable: "InazumaPwsh",
    sha256: "10e967d72b80935bc11071a66fef69cba271de87dea852c0299053813a0781d3",
  },
  "darwin-arm64": {
    name: "contexttrim-2.0.2-darwin-arm64.vsix",
    runtime: "osx-arm64",
    executable: "InazumaPwsh",
    sha256: "d2eadadc50cde101e25fa2a09cb0751d7e3c58227e3611dde483e0f1aac589f5",
  },
};

const asset = assets[target];
if (!asset) {
  throw new Error(`Unknown target ${target ?? "<missing>"}. Expected one of: ${Object.keys(assets).join(", ")}`);
}

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const extensionRoot = path.join(root, "extensions", "shintoghi");
const serverRoot = path.join(extensionRoot, "server");
const downloadRoot = await mkdtemp(path.join(os.tmpdir(), "agent-guard-contexttrim-"));
try {
  execFileSync("gh", [
    "release",
    "download",
    "v2.0.2",
    "--repo",
    "furukawa658/zuma",
    "--pattern",
    asset.name,
    "--dir",
    downloadRoot,
    "--clobber",
  ], { stdio: "inherit" });
  const archive = await readFile(path.join(downloadRoot, asset.name));
  const actualSha256 = createHash("sha256").update(archive).digest("hex");
  assert.equal(actualSha256, asset.sha256, `ContextTrim asset hash mismatch for ${asset.name}`);

  const entries = unzipSync(archive);
  const prefix = `extension/server/${asset.runtime}/`;
  const runtimeEntries = Object.entries(entries).filter(([name]) => name.startsWith(prefix) && !name.endsWith("/"));
  assert.ok(runtimeEntries.length >= 3, `ContextTrim ${target} runtime is incomplete`);

  await rm(serverRoot, { recursive: true, force: true });
  const destination = path.join(serverRoot, asset.runtime);
  await mkdir(destination, { recursive: true });
  for (const [name, bytes] of runtimeEntries) {
    const relativeName = name.slice(prefix.length);
    assert.ok(relativeName && !path.isAbsolute(relativeName) && !relativeName.includes(".."));
    const output = path.join(destination, relativeName);
    await mkdir(path.dirname(output), { recursive: true });
    await writeFile(output, bytes);
  }

  if (!target.startsWith("win32")) {
    await chmod(path.join(destination, asset.executable), 0o755);
  }

  console.log(JSON.stringify({
    target,
    runtime: asset.runtime,
    asset: asset.name,
    sha256: actualSha256,
    files: runtimeEntries.length,
  }));
} finally {
  await rm(downloadRoot, { recursive: true, force: true });
}
