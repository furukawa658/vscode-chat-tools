import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { findRepositoryRoot, readBodyFile } from "../src/shintoghi/issue-readiness/body-file";
import { MAX_BODY_BYTES } from "../src/shintoghi/issue-readiness/types";

const base = mkdtempSync(join(tmpdir(), "issue-paths-"));
const root = join(base, "repo");
const outside = join(base, "outside");
mkdirSync(join(root, ".git"), { recursive: true });
mkdirSync(join(root, "sub"));
mkdirSync(outside);
writeFileSync(join(outside, "body.md"), "outside");
writeFileSync(join(root, "body.md"), "inside");
writeFileSync(join(root, "huge.md"), Buffer.alloc(MAX_BODY_BYTES + 1, "a"));
// junction は Windows でも管理者権限なしに作成できる
symlinkSync(outside, join(root, "link"), "junction");
afterAll(() => rmSync(base, { recursive: true, force: true }));

const error = (path: string) => (readBodyFile(root, root, path) as { error?: string }).error;

describe("Issue Readiness body file paths", () => {
  test("reads a regular file inside the repository", () => {
    expect(readBodyFile(root, join(root, "sub"), "../body.md")).toEqual({ text: "inside" });
    expect(findRepositoryRoot(join(root, "sub"))).toBe(root);
  });

  test("rejects traversal, linked directories, missing files, directories, and large files", () => {
    expect(error("../outside/body.md")).toContain("outside the repository");
    expect(error(join(outside, "body.md"))).toContain("outside the repository");
    expect(error("link/body.md")).toContain("outside the repository");
    expect(error("link")).toContain("symbolic link");
    expect(error("none.md")).toContain("does not exist");
    expect(error("sub")).toBeDefined();
    expect(error("huge.md")).toContain("2 MB");
  });
});
