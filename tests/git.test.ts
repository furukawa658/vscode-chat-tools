import { describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkpoint, diffSummary, GitCheckpointTypeConflictError, GitIndexLockedError, GitOperationLockedError, restoreCheckpoint, updateCheckpointRef } from "../src/core/git";

const g = (cwd: string, ...a: string[]) => execFileSync("git", a, { cwd, encoding: "utf8" }).trim();

describe("checkpoint", () => {
  test("作業ブランチを変えず専用参照へ記録する", () => {
    const d = mkdtempSync(join(tmpdir(), "repo-"));
    g(d, "init", "-b", "main");
    g(d, "config", "user.email", "a@b.c");
    g(d, "config", "user.name", "t");
    writeFileSync(join(d, "a.txt"), "1");
    g(d, "add", "a.txt");
    g(d, "commit", "-m", "init");
    const head = g(d, "rev-parse", "HEAD");
    writeFileSync(join(d, "b.txt"), "未追跡");
    const c = checkpoint(d, "refs/eien/checkpoint", join(mkdtempSync(join(tmpdir(), "idx-")), "index"), "eien checkpoint #0 (baseline)");
    expect(g(d, "rev-parse", "HEAD")).toBe(head);
    expect(g(d, "rev-parse", `${c}^`)).toBe(head);
    expect(g(d, "rev-parse", "refs/eien/checkpoint")).toBe(c!);
    expect(g(d, "show", "--stat", "--format=", c!)).toContain("b.txt");
    expect(g(d, "status", "--short")).toBe("?? b.txt");
    writeFileSync(join(d, "b.txt"), "2");
    const next = checkpoint(d, "refs/eien/checkpoint", join(mkdtempSync(join(tmpdir(), "idx-")), "index"), "eien checkpoint #1 (intervention)");
    expect(g(d, "rev-parse", `${next}^`)).toBe(c!);
    const restarted = checkpoint(d, "refs/eien/checkpoint", join(mkdtempSync(join(tmpdir(), "idx-")), "index"), "eien checkpoint #0 (baseline)");
    expect(g(d, "rev-parse", `${restarted}^1`)).toBe(head);
    expect(g(d, "rev-parse", `${restarted}^2`)).toBe(next!);
  }, 30_000);

  test("秘密を除外し通常indexを変えず日本語パスを保存する", () => {
    const d = mkdtempSync(join(tmpdir(), "repo-"));
    g(d, "init", "-b", "main");
    g(d, "config", "user.email", "a@b.c");
    g(d, "config", "user.name", "t");
    mkdirSync(join(d, "資料"), { recursive: true });
    mkdirSync(join(d, "secrets"), { recursive: true });
    writeFileSync(join(d, "a.txt"), "1");
    writeFileSync(join(d, ".env"), "TOKEN=secret");
    g(d, "add", ".");
    g(d, "commit", "-m", "init");
    writeFileSync(join(d, ".env"), "TOKEN=changed");
    writeFileSync(join(d, ".env.example"), "TOKEN=");
    writeFileSync(join(d, "資料", "設計.txt"), "公開してよい設計");
    writeFileSync(join(d, "secrets", "staged.txt"), "secret");
    g(d, "add", join("secrets", "staged.txt"));

    const head = g(d, "rev-parse", "HEAD");
    const index = g(d, "ls-files", "--stage");
    const status = g(d, "status", "--short");
    const changedSecretBlob = g(d, "hash-object", ".env");
    const tmpIndex = join(mkdtempSync(join(tmpdir(), "idx-")), "index");
    const commit = checkpoint(d, "refs/eien/checkpoint", tmpIndex, "eien checkpoint #0 (baseline)");
    const treeFiles = g(d, "ls-tree", "-r", "-z", "--name-only", commit!).split("\0").filter(Boolean);

    expect(treeFiles).not.toContain(".env");
    expect(treeFiles).not.toContain("secrets/staged.txt");
    expect(treeFiles).toContain(".env.example");
    expect(treeFiles).toContain("資料/設計.txt");
    expect(g(d, "rev-parse", "HEAD")).toBe(head);
    expect(g(d, "ls-files", "--stage")).toBe(index);
    expect(g(d, "status", "--short")).toBe(status);
    expect(() => g(d, "cat-file", "-e", changedSecretBlob)).toThrow();
    expect(existsSync(tmpIndex)).toBe(false);
  }, 30_000);

  test("旧値付きupdate-refで複数窓の上書きを防ぐ", () => {
    const d = mkdtempSync(join(tmpdir(), "repo-"));
    g(d, "init", "-b", "main");
    g(d, "config", "user.email", "a@b.c");
    g(d, "config", "user.name", "t");
    writeFileSync(join(d, "a.txt"), "1");
    g(d, "add", "a.txt");
    g(d, "commit", "-m", "init");
    const head = g(d, "rev-parse", "HEAD");
    const tree = g(d, "rev-parse", `${head}^{tree}`);
    const first = g(d, "-c", "commit.gpgsign=false", "commit-tree", tree, "-m", "first", "-p", head);
    const second = g(d, "-c", "commit.gpgsign=false", "commit-tree", tree, "-m", "second", "-p", head);

    updateCheckpointRef(d, "refs/eien/checkpoint", first, "");
    expect(() => updateCheckpointRef(d, "refs/eien/checkpoint", second, "")).toThrow();
    expect(g(d, "rev-parse", "refs/eien/checkpoint")).toBe(first);
    updateCheckpointRef(d, "refs/eien/checkpoint", second, first);
    expect(g(d, "rev-parse", "refs/eien/checkpoint")).toBe(second);
  }, 30_000);

  test("安全な先端でも秘密入り祖先があれば新しいbaselineへ連鎖しない", () => {
    const d = mkdtempSync(join(tmpdir(), "repo-"));
    g(d, "init", "-b", "main");
    g(d, "config", "user.email", "a@b.c");
    g(d, "config", "user.name", "t");
    writeFileSync(join(d, "a.txt"), "safe");
    g(d, "add", ".");
    g(d, "commit", "-m", "safe-head");
    const head = g(d, "rev-parse", "HEAD");

    writeFileSync(join(d, ".env"), "TOKEN=old");
    g(d, "add", ".env");
    const unsafeTree = g(d, "write-tree");
    const unsafeCheckpoint = g(d, "-c", "commit.gpgsign=false", "commit-tree", unsafeTree, "-m", "unsafe-checkpoint", "-p", head);
    const safeTree = g(d, "rev-parse", `${head}^{tree}`);
    const safeTip = g(d, "-c", "commit.gpgsign=false", "commit-tree", safeTree, "-m", "safe-tip", "-p", unsafeCheckpoint);
    g(d, "reset", "--mixed", head);
    g(d, "update-ref", "refs/eien/checkpoint", safeTip);

    const safeCheckpoint = checkpoint(d, "refs/eien/checkpoint", join(mkdtempSync(join(tmpdir(), "idx-")), "index"), "eien checkpoint #0 (baseline)");
    const parents = g(d, "rev-list", "--parents", "-n", "1", safeCheckpoint!).split(" ").slice(1);
    expect(parents).toEqual([head]);
    expect(g(d, "ls-tree", "-r", "--name-only", safeCheckpoint!).split(/\r?\n/)).not.toContain(".env");
  }, 30_000);

  test("古い秘密入りcheckpointも除外対象を上書きしない", () => {
    const d = mkdtempSync(join(tmpdir(), "repo-"));
    g(d, "init", "-b", "main");
    g(d, "config", "user.email", "a@b.c");
    g(d, "config", "user.name", "t");
    writeFileSync(join(d, "a.txt"), "saved");
    writeFileSync(join(d, ".env"), "TOKEN=old");
    g(d, "add", ".");
    g(d, "commit", "-m", "checkpoint-with-secret");
    const checkpointCommit = g(d, "rev-parse", "HEAD");
    g(d, "update-ref", "refs/eien/checkpoint", checkpointCommit);
    g(d, "update-ref", "refs/worktree/eien/checkpoint", checkpointCommit);
    writeFileSync(join(d, "a.txt"), "modified");
    writeFileSync(join(d, ".env"), "TOKEN=current");
    writeFileSync(join(d, "extra.txt"), "keep");
    const index = g(d, "ls-files", "--stage");
    const tmpIndex = join(mkdtempSync(join(tmpdir(), "idx-")), "index");

    expect(restoreCheckpoint(d, "refs/eien/checkpoint", tmpIndex)).toBe(true);
    expect(readFileSync(join(d, "a.txt"), "utf8")).toBe("saved");
    expect(execFileSync("git", ["status", "--short"], { cwd: d, encoding: "utf8" })).toContain("extra.txt");
    expect(g(d, "ls-files", "--stage")).toBe(index);
    expect(readFileSync(join(d, ".env"), "utf8")).toBe("TOKEN=current");
    expect(readFileSync(join(d, "extra.txt"), "utf8")).toBe("keep");
    expect(existsSync(tmpIndex)).toBe(false);
  }, 30_000);

  test("サブフォルダーから全リポジトリをcheckpointする", () => {
    const d = mkdtempSync(join(tmpdir(), "repo-"));
    g(d, "init", "-b", "main");
    g(d, "config", "user.email", "a@b.c");
    g(d, "config", "user.name", "t");
    mkdirSync(join(d, "sub"), { recursive: true });
    writeFileSync(join(d, "root.txt"), "root-old");
    writeFileSync(join(d, "sub", "a.txt"), "sub-old");
    g(d, "add", ".");
    g(d, "commit", "-m", "init");
    writeFileSync(join(d, "root.txt"), "root-new");
    writeFileSync(join(d, "sub", "a.txt"), "sub-new");

    const commit = checkpoint(join(d, "sub"), "refs/eien/checkpoint", join(mkdtempSync(join(tmpdir(), "idx-")), "index"), "eien checkpoint #0 (baseline)");
    expect(g(d, "show", `${commit}:root.txt`)).toBe("root-new");
    expect(g(d, "show", `${commit}:sub/a.txt`)).toBe("sub-new");
  }, 30_000);

  test("renameとステージ後の削除をcheckpointへ反映する", () => {
    const d = mkdtempSync(join(tmpdir(), "repo-"));
    g(d, "init", "-b", "main");
    g(d, "config", "user.email", "a@b.c");
    g(d, "config", "user.name", "t");
    writeFileSync(join(d, "a.txt"), "rename-me");
    g(d, "add", "a.txt");
    g(d, "commit", "-m", "init");
    g(d, "mv", "a.txt", "b.txt");
    writeFileSync(join(d, "staged.txt"), "delete-after-stage");
    g(d, "add", "staged.txt");
    rmSync(join(d, "staged.txt"));

    const commit = checkpoint(d, "refs/eien/checkpoint", join(mkdtempSync(join(tmpdir(), "idx-")), "index"), "eien checkpoint #0 (baseline)");
    const files = g(d, "ls-tree", "-r", "--name-only", commit!).split(/\r?\n/);
    expect(files).not.toContain("a.txt");
    expect(files).not.toContain("staged.txt");
    expect(files).toContain("b.txt");
  }, 30_000);

  test("linked worktreeごとにcheckpointを分離して復元する", () => {
    const d = mkdtempSync(join(tmpdir(), "repo-"));
    const linked = mkdtempSync(join(tmpdir(), "repo-linked-"));
    rmSync(linked, { recursive: true, force: true });
    g(d, "init", "-b", "main");
    g(d, "config", "user.email", "a@b.c");
    g(d, "config", "user.name", "t");
    writeFileSync(join(d, "a.txt"), "base");
    g(d, "add", "a.txt");
    g(d, "commit", "-m", "init");
    g(d, "worktree", "add", "-b", "feature", linked);

    writeFileSync(join(d, "a.txt"), "main-snapshot");
    const mainCheckpoint = checkpoint(d, "refs/eien/checkpoint", join(mkdtempSync(join(tmpdir(), "idx-")), "index"), "eien checkpoint #0 (baseline)");
    writeFileSync(join(linked, "a.txt"), "feature-snapshot");
    const featureCheckpoint = checkpoint(linked, "refs/eien/checkpoint", join(mkdtempSync(join(tmpdir(), "idx-")), "index"), "eien checkpoint #0 (baseline)");
    expect(g(d, "rev-parse", "refs/eien/checkpoint")).toBe(featureCheckpoint!);
    expect(g(d, "rev-parse", "refs/worktree/eien/checkpoint")).toBe(mainCheckpoint!);
    expect(g(linked, "rev-parse", "refs/worktree/eien/checkpoint")).toBe(featureCheckpoint!);

    writeFileSync(join(d, "a.txt"), "modified-main");
    restoreCheckpoint(d, "refs/eien/checkpoint", join(mkdtempSync(join(tmpdir(), "idx-")), "index"));
    expect(readFileSync(join(d, "a.txt"), "utf8")).toBe("main-snapshot");
    expect(readFileSync(join(linked, "a.txt"), "utf8")).toBe("feature-snapshot");
  }, 45_000);

  test("ファイルとディレクトリの衝突時は復元せず秘密も残す", () => {
    const d = mkdtempSync(join(tmpdir(), "repo-"));
    g(d, "init", "-b", "main");
    g(d, "config", "user.email", "a@b.c");
    g(d, "config", "user.name", "t");
    mkdirSync(join(d, "conf"), { recursive: true });
    writeFileSync(join(d, "conf", "app"), "saved-file");
    g(d, "add", ".");
    g(d, "commit", "-m", "init");
    checkpoint(d, "refs/eien/checkpoint", join(mkdtempSync(join(tmpdir(), "idx-")), "index"), "eien checkpoint #0 (baseline)");
    rmSync(join(d, "conf", "app"));
    mkdirSync(join(d, "conf", "app"));
    writeFileSync(join(d, "conf", "app", ".env"), "TOKEN=current");
    writeFileSync(join(d, "conf", "app", "notes.md"), "keep");

    expect(() => restoreCheckpoint(d, "refs/eien/checkpoint", join(mkdtempSync(join(tmpdir(), "idx-")), "index")))
      .toThrow(GitCheckpointTypeConflictError);
    expect(readFileSync(join(d, "conf", "app", ".env"), "utf8")).toBe("TOKEN=current");
    expect(readFileSync(join(d, "conf", "app", "notes.md"), "utf8")).toBe("keep");
  }, 30_000);

  test("worktree固有checkpointがなければ共有refを復元しない", () => {
    const d = mkdtempSync(join(tmpdir(), "repo-"));
    const linked = mkdtempSync(join(tmpdir(), "repo-linked-"));
    rmSync(linked, { recursive: true, force: true });
    g(d, "init", "-b", "main");
    g(d, "config", "user.email", "a@b.c");
    g(d, "config", "user.name", "t");
    writeFileSync(join(d, "a.txt"), "main-snapshot");
    g(d, "add", "a.txt");
    g(d, "commit", "-m", "init");
    g(d, "worktree", "add", "-b", "feature", linked);
    checkpoint(d, "refs/eien/checkpoint", join(mkdtempSync(join(tmpdir(), "idx-")), "index"), "eien checkpoint #0 (baseline)");
    writeFileSync(join(linked, "a.txt"), "feature-work");

    expect(() => restoreCheckpoint(linked, "refs/eien/checkpoint", join(mkdtempSync(join(tmpdir(), "idx-")), "index"))).toThrow();
    expect(readFileSync(join(linked, "a.txt"), "utf8")).toBe("feature-work");
  }, 45_000);

  test("checkpointのディレクトリをファイルへ置換しても復元しない", () => {
    const d = mkdtempSync(join(tmpdir(), "repo-"));
    g(d, "init", "-b", "main");
    g(d, "config", "user.email", "a@b.c");
    g(d, "config", "user.name", "t");
    mkdirSync(join(d, "conf", "app"), { recursive: true });
    writeFileSync(join(d, "conf", "app", "config.txt"), "saved");
    g(d, "add", ".");
    g(d, "commit", "-m", "init");
    checkpoint(d, "refs/eien/checkpoint", join(mkdtempSync(join(tmpdir(), "idx-")), "index"), "eien checkpoint #0 (baseline)");
    rmSync(join(d, "conf", "app"), { recursive: true });
    writeFileSync(join(d, "conf", "app"), "current-file");

    expect(() => restoreCheckpoint(d, "refs/eien/checkpoint", join(mkdtempSync(join(tmpdir(), "idx-")), "index")))
      .toThrow(GitCheckpointTypeConflictError);
    expect(readFileSync(join(d, "conf", "app"), "utf8")).toBe("current-file");
  }, 30_000);

  test("既存NightCap操作lockを持つプロセスから奪わない", () => {
    const d = mkdtempSync(join(tmpdir(), "repo-"));
    g(d, "init", "-b", "main");
    g(d, "config", "user.email", "a@b.c");
    g(d, "config", "user.name", "t");
    writeFileSync(join(d, "a.txt"), "saved");
    g(d, "add", "a.txt");
    g(d, "commit", "-m", "init");
    const lockPath = join(d, ".git", "nightcap-operation.lock");
    writeFileSync(lockPath, JSON.stringify({ pid: process.pid, startedAt: new Date().toISOString() }));

    expect(() => checkpoint(d, "refs/eien/checkpoint", join(mkdtempSync(join(tmpdir(), "idx-")), "index"), "eien checkpoint #0 (baseline)"))
      .toThrow(GitOperationLockedError);
    expect(existsSync(lockPath)).toBe(true);
  }, 15_000);

  test("サブフォルダーから復元してもリポジトリ直下へ戻す", () => {
    const d = mkdtempSync(join(tmpdir(), "repo-"));
    g(d, "init", "-b", "main");
    g(d, "config", "user.email", "a@b.c");
    g(d, "config", "user.name", "t");
    mkdirSync(join(d, "sub"), { recursive: true });
    writeFileSync(join(d, "root.txt"), "root-saved");
    writeFileSync(join(d, "sub", "a.txt"), "saved");
    g(d, "add", ".");
    g(d, "commit", "-m", "init");
    const commit = g(d, "rev-parse", "HEAD");
    g(d, "update-ref", "refs/eien/checkpoint", commit);
    g(d, "update-ref", "refs/worktree/eien/checkpoint", commit);
    writeFileSync(join(d, "sub", "a.txt"), "modified");

    expect(restoreCheckpoint(join(d, "sub"), "refs/eien/checkpoint", join(mkdtempSync(join(tmpdir(), "idx-")), "index"))).toBe(true);
    expect(readFileSync(join(d, "sub", "a.txt"), "utf8")).toBe("saved");
    expect(readFileSync(join(d, "root.txt"), "utf8")).toBe("root-saved");
    expect(existsSync(join(d, "sub", "sub"))).toBe(false);
  }, 30_000);

  test("skip-worktreeのローカル内容を復元で上書きしない", () => {
    const d = mkdtempSync(join(tmpdir(), "repo-"));
    g(d, "init", "-b", "main");
    g(d, "config", "user.email", "a@b.c");
    g(d, "config", "user.name", "t");
    writeFileSync(join(d, "config.json"), "saved");
    writeFileSync(join(d, "other.txt"), "other-saved");
    g(d, "add", ".");
    g(d, "commit", "-m", "init");
    checkpoint(d, "refs/eien/checkpoint", join(mkdtempSync(join(tmpdir(), "idx-")), "index"), "eien checkpoint #0 (baseline)");
    writeFileSync(join(d, "config.json"), "local-sparse-value");
    writeFileSync(join(d, "other.txt"), "modified");
    g(d, "update-index", "--skip-worktree", "config.json");

    restoreCheckpoint(d, "refs/eien/checkpoint", join(mkdtempSync(join(tmpdir(), "idx-")), "index"));
    expect(readFileSync(join(d, "config.json"), "utf8")).toBe("local-sparse-value");
    expect(readFileSync(join(d, "other.txt"), "utf8")).toBe("other-saved");
  }, 30_000);

  test("通常indexのロック中はスキップする", () => {
    const d = mkdtempSync(join(tmpdir(), "repo-"));
    g(d, "init", "-b", "main");
    g(d, "config", "user.email", "a@b.c");
    g(d, "config", "user.name", "t");
    writeFileSync(join(d, "a.txt"), "1");
    g(d, "add", "a.txt");
    g(d, "commit", "-m", "init");
    writeFileSync(join(d, ".git", "index.lock"), "locked");
    expect(() => checkpoint(d, "refs/eien/checkpoint", join(mkdtempSync(join(tmpdir(), "idx-")), "index"), "cp #0"))
      .toThrow(GitIndexLockedError);
    expect(() => restoreCheckpoint(d, "refs/eien/checkpoint", join(mkdtempSync(join(tmpdir(), "idx-")), "index")))
      .toThrow(GitIndexLockedError);
  }, 15_000);

  test("差分概要を指定ファイルへ限定する", () => {
    const d = mkdtempSync(join(tmpdir(), "repo-"));
    g(d, "init", "-b", "main");
    g(d, "config", "user.email", "a@b.c");
    g(d, "config", "user.name", "t");
    writeFileSync(join(d, "a.txt"), "1\n");
    writeFileSync(join(d, "b.txt"), "1\n");
    g(d, "add", ".");
    g(d, "commit", "-m", "init");
    writeFileSync(join(d, "a.txt"), "2\n");
    writeFileSync(join(d, "b.txt"), "2\n");
    const summary = diffSummary([d], [join(d, "a.txt")]);
    expect(summary).toContain("a.txt");
    expect(summary).not.toContain("b.txt");
  }, 15_000);
});
