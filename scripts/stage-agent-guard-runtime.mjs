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
    name: "contexttrim-2.0.3-win32-x64.vsix",
    runtime: "win-x64",
    executable: "InazumaPwsh.exe",
    sha256: "0a8358de6f88df9092c9d60147e50f69d4f06da5982596c7bbdd2955d5b09f26",
  },
  "linux-x64": {
    name: "contexttrim-2.0.3-linux-x64.vsix",
    runtime: "linux-x64",
    executable: "InazumaPwsh",
    sha256: "a316aaf1cd8bc1a264e18518556e3ed643c5b050f19952eb053758f8b0da5c5c",
  },
  "linux-arm64": {
    name: "contexttrim-2.0.3-linux-arm64.vsix",
    runtime: "linux-arm64",
    executable: "InazumaPwsh",
    sha256: "691eedf49651da88c2ee3625aeb39dc6db22c4dbd75d26bfbcfbb507dfc43847",
  },
  "darwin-x64": {
    name: "contexttrim-2.0.3-darwin-x64.vsix",
    runtime: "osx-x64",
    executable: "InazumaPwsh",
    sha256: "be227ad25fa9724ef6133a76b33a9234de71962b1ea5b66bd58a01909e0fc25e",
  },
  "darwin-arm64": {
    name: "contexttrim-2.0.3-darwin-arm64.vsix",
    runtime: "osx-arm64",
    executable: "InazumaPwsh",
    sha256: "0731b8e95dc17dc1bdb87970b6634debb2d8b909264b6f8a00af63be7fe5ba20",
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
    "v2.0.3",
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
