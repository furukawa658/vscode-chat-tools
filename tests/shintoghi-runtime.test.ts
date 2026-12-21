import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { binaryFileName, runVerdict } from "../src/shintoghi/runtime";

const root = mkdtempSync(join(tmpdir(), "shintoghi-runtime-"));
const extensionRoot = join(import.meta.dir, "..", "extensions", "shintoghi");

afterAll(() => rmSync(root, { recursive: true, force: true }));

describe("Code Guard native runtime", () => {
  test("selects a platform-specific binary", () => {
    const manifest = JSON.parse(readFileSync(join(extensionRoot, "package.json"), "utf8"));
    const cargoManifest = readFileSync(join(extensionRoot, "rust-core", "Cargo.toml"), "utf8");
    expect(binaryFileName("win32", "x64")).toBe("shintoghi-win32-x64.exe");
    expect(binaryFileName("darwin", "arm64")).toBe("shintoghi-darwin-arm64");
    expect(binaryFileName("linux", "x64")).toBe("shintoghi-linux-x64");
    expect(cargoManifest).toContain(`version = "${manifest.version}"`);
  });

  test("converts an outlier exit code into a structured verdict", async () => {
    for (const name of ["list", "create", "update", "delete"]) {
      writeFileSync(join(root, `${name}.ts`), `import { authorize } from './auth'; export async function ${name}Item(request) { const user = authorize(request); if (!user) return error('forbidden'); return { ok: true, item: await repository.${name}(request.id) }; }`);
    }
    const target = join(root, "update.ts");
    writeFileSync(target, "export const handler = input => database.rawSql(input.sql);");
    const verdict = await runVerdict(extensionRoot, {
      file: target,
      minReferenceFiles: 3,
      maxReferenceFiles: 40,
      maxFileBytes: 200_000,
      alpha: 0.05,
      rank: 3,
      statePath: join(root, "state.json"),
    });
    expect(verdict.verdict).toBe("outlier");
    expect(verdict.action).toBe("READ_REFERENCE_AND_ALIGN");
    expect(verdict.loop_guard).toBe("blocked-once");
  });
});
