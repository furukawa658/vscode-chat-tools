import { execFileSync } from "node:child_process";
import { closeSync, existsSync, lstatSync, openSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { constants } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { isProtectedPath } from "../shintoghi/hook-policy";

function git(cwd: string, args: string[], env?: NodeJS.ProcessEnv): string {
  return execFileSync("git", args, { cwd, encoding: "utf8", env: { ...process.env, ...env }, maxBuffer: 20 * 1024 * 1024 });
}

function gitInput(cwd: string, args: string[], input: string, env?: NodeJS.ProcessEnv): string {
  return execFileSync("git", args, {
    cwd,
    input,
    encoding: "utf8",
    env: { ...process.env, ...env },
    maxBuffer: 20 * 1024 * 1024,
  });
}

export function isRepo(cwd: string): boolean {
  try {
    return git(cwd, ["rev-parse", "--is-inside-work-tree"]).trim() === "true";
  } catch {
    return false;
  }
}

function pathspecsFor(folder: string, files: string[]): string[] {
  return files.flatMap((file) => {
    const path = isAbsolute(file) ? relative(folder, file).replaceAll("\\", "/") : file;
    return path === "" || path === ".." || path.startsWith("../") ? [] : [`:(literal)${path}`];
  });
}

/** 全フォルダーまたは指定ファイルの変更概要(status + diff --stat)を返す。 */
export function diffSummary(folders: string[], files: string[] = []): string {
  const out: string[] = [];
  for (const f of folders) {
    if (!isRepo(f)) continue;
    const patterns = pathspecsFor(f, files);
    if (files.length > 0 && patterns.length === 0) continue;
    const pathArgs = files.length > 0 ? ["--", ...patterns] : [];
    const statusArgs = ["status", "--short", "--branch", ...pathArgs];
    const statArgs = ["diff", "HEAD", "--stat", ...pathArgs];
    const status = git(f, statusArgs).trim();
    const stat = git(f, statArgs).trim();
    if (files.length === 0 || stat || status.split(/\r?\n/).slice(1).some(Boolean)) {
      out.push(`### ${f}\n\`\`\`\n${status}\n${stat}\n\`\`\``);
    }
  }
  return out.join("\n\n");
}

export class GitIndexLockedError extends Error {}
export class GitOperationLockedError extends Error {}
export class GitCheckpointTypeConflictError extends Error {}

function removePathsFromIndex(cwd: string, env: NodeJS.ProcessEnv, paths: string[]): string[] {
  for (let offset = 0; offset < paths.length; offset += 100) {
    const batch = paths.slice(offset, offset + 100);
    gitInput(cwd, ["update-index", "--force-remove", "-z", "--stdin"], `${batch.join("\0")}\0`, env);
  }
  return paths;
}

function removeProtectedPathsFromIndex(cwd: string, env: NodeJS.ProcessEnv): string[] {
  const paths = git(cwd, ["ls-files", "-z", "--cached"], env).split("\0").filter(Boolean);
  return removePathsFromIndex(cwd, env, paths.filter((path) => isProtectedPath(path)));
}

function checkpointPaths(repositoryRoot: string, head: string): string[] {
  const paths = new Set(git(repositoryRoot, ["ls-files", "-z", "--cached"]).split("\0").filter(Boolean));
  for (const path of git(repositoryRoot, ["ls-files", "-z", "--others", "--exclude-standard"]).split("\0").filter(Boolean)) paths.add(path);
  if (head) {
    for (const path of git(repositoryRoot, ["diff", "-z", "--no-renames", "--name-only", "HEAD"]).split("\0").filter(Boolean)) paths.add(path);
  }
  const skipped = new Set(git(repositoryRoot, ["ls-files", "-z", "-v", "--cached"])
    .split("\0")
    .filter((entry) => entry.startsWith("S "))
    .map((entry) => entry.slice(2)));
  return [...paths].filter((path) => !skipped.has(path));
}

function pathExists(path: string): boolean {
  try {
    lstatSync(path);
    return true;
  } catch {
    return false;
  }
}

function addCheckpointPaths(repositoryRoot: string, paths: string[], env: NodeJS.ProcessEnv): void {
  const safePaths = paths.filter((path) => !isProtectedPath(path));
  const existingPaths = safePaths.filter((path) => pathExists(resolve(repositoryRoot, path)));
  const missingPaths = safePaths.filter((path) => !pathExists(resolve(repositoryRoot, path)));
  if (existingPaths.length > 0) {
    const input = `${existingPaths.map((path) => `:(literal)${path}`).join("\0")}\0`;
    gitInput(repositoryRoot, ["add", "-A", "-f", "--pathspec-from-file=-", "--pathspec-file-nul"], input, env);
  }
  if (missingPaths.length > 0) {
    gitInput(repositoryRoot, ["update-index", "--force-remove", "-z", "--stdin"], `${missingPaths.join("\0")}\0`, env);
  }
}

function historyContainsProtectedPaths(repositoryRoot: string, commit: string, head: string): boolean {
  if (!commit) return false;
  const revisionArgs = head ? [commit, "--not", head] : [commit];
  const commits = git(repositoryRoot, ["rev-list", ...revisionArgs]).split(/\r?\n/).filter(Boolean);
  return commits.some((historyCommit) => git(repositoryRoot, ["ls-tree", "-r", "-z", "--name-only", historyCommit])
    .split("\0")
    .filter(Boolean)
    .some((path) => isProtectedPath(path)));
}

function removeTemporaryIndex(tmpIndex: string): void {
  rmSync(tmpIndex, { force: true });
  rmSync(`${tmpIndex}.lock`, { force: true });
}

function ensureNormalIndexUnlocked(cwd: string): void {
  const reportedIndexLock = git(cwd, ["rev-parse", "--git-path", "index.lock"]).trim();
  const indexLock = isAbsolute(reportedIndexLock) ? reportedIndexLock : resolve(cwd, reportedIndexLock);
  if (existsSync(indexLock)) throw new GitIndexLockedError("Git index is locked");
}

function worktreeRefName(refName: string): string {
  return refName.startsWith("refs/") ? `refs/worktree/${refName.slice(5)}` : refName;
}

function withOperationLock<T>(repositoryRoot: string, operation: () => T): T {
  const commonDir = git(repositoryRoot, ["rev-parse", "--path-format=absolute", "--git-common-dir"]).trim();
  const lockPath = join(commonDir, "nightcap-operation.lock");
  let descriptor: number | undefined;
  try {
    try {
      descriptor = openSync(lockPath, constants.O_CREAT | constants.O_EXCL | constants.O_WRONLY, 0o600);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
      let ownerPid = 0;
      try {
        ownerPid = Number(JSON.parse(readFileSync(lockPath, "utf8")).pid);
      } catch {
        if (Date.now() - statSync(lockPath).mtimeMs > 3_600_000) rmSync(lockPath, { force: true });
      }
      if (ownerPid > 0) {
        try {
          process.kill(ownerPid, 0);
          throw new GitOperationLockedError(`NightCap operation is already running in process ${ownerPid}`);
        } catch (probeError) {
          if (probeError instanceof GitOperationLockedError) throw probeError;
          if ((probeError as NodeJS.ErrnoException).code === "EPERM") {
            throw new GitOperationLockedError(`NightCap operation lock owner ${ownerPid} is still active`);
          }
          rmSync(lockPath, { force: true });
        }
      }
      descriptor = openSync(lockPath, constants.O_CREAT | constants.O_EXCL | constants.O_WRONLY, 0o600);
    }
    writeFileSync(descriptor, JSON.stringify({ pid: process.pid, startedAt: new Date().toISOString() }), "utf8");
    return operation();
  } finally {
    if (descriptor !== undefined) {
      closeSync(descriptor);
      rmSync(lockPath, { force: true });
    }
  }
}

function assertRestorePathsCompatible(repositoryRoot: string, env: NodeJS.ProcessEnv): void {
  const repositoryPath = resolve(repositoryRoot);
  const entries = git(repositoryRoot, ["ls-files", "-z", "--stage"], env).split("\0").filter(Boolean);
  for (const entry of entries) {
    const separator = entry.indexOf("\t");
    if (separator < 0) continue;
    const path = entry.slice(separator + 1);
    const mode = entry.slice(0, entry.indexOf(" "));
    const target = resolve(repositoryPath, path);
    const targetRelative = relative(repositoryPath, target);
    if (targetRelative === ".." || targetRelative.startsWith(`..${process.platform === "win32" ? "\\" : "/"}`)) {
      throw new GitCheckpointTypeConflictError(`Checkpoint path escapes repository: ${path}`);
    }
    if (mode !== "160000" && pathExists(target) && lstatSync(target).isDirectory()) {
      throw new GitCheckpointTypeConflictError(`Checkpoint path would replace directory: ${path}`);
    }
    for (let parent = dirname(target); parent !== repositoryPath; parent = dirname(parent)) {
      if (pathExists(parent) && !lstatSync(parent).isDirectory()) {
        throw new GitCheckpointTypeConflictError(`Checkpoint path has a non-directory parent: ${path}`);
      }
    }
  }
}

export function updateCheckpointRef(cwd: string, refName: string, commit: string, expectedPrevious: string): void {
  const objectFormat = git(cwd, ["rev-parse", "--show-object-format"]).trim();
  const expected = expectedPrevious || "0".repeat(objectFormat === "sha256" ? 64 : 40);
  git(cwd, ["update-ref", refName, commit, expected]);
}

/** 作業ブランチ・既定インデックスに触れず、一時インデックスで作業ツリーを専用参照へ記録する。 */
export function checkpoint(cwd: string, refName: string, tmpIndex: string, message: string): string | undefined {
  if (!isRepo(cwd)) return undefined;
  const repositoryRoot = git(cwd, ["rev-parse", "--show-toplevel"]).trim();
  return withOperationLock(repositoryRoot, () => {
    ensureNormalIndexUnlocked(repositoryRoot);
    const env = { GIT_INDEX_FILE: tmpIndex };
    try {
      const head = (() => {
        try {
          return git(repositoryRoot, ["rev-parse", "--verify", "HEAD"]).trim();
        } catch {
          return "";
        }
      })();
      const scopedRef = worktreeRefName(refName);
      const previousCheckpoint = (() => {
        try {
          return git(repositoryRoot, ["rev-parse", "--verify", scopedRef]).trim();
        } catch {
          return "";
        }
      })();
      const previousSharedCheckpoint = (() => {
        try {
          return git(repositoryRoot, ["rev-parse", "--verify", refName]).trim();
        } catch {
          return "";
        }
      })();
      if (head) git(repositoryRoot, ["read-tree", head], env);
      removeProtectedPathsFromIndex(repositoryRoot, env);
      addCheckpointPaths(repositoryRoot, checkpointPaths(repositoryRoot, head), env);
      const tree = git(repositoryRoot, ["write-tree"], env).trim();
      const isBaseline = /checkpoint #0(?:\s|\(|$)/.test(message);
      const parent = isBaseline ? head : previousCheckpoint || head;
      const args = ["-c", "commit.gpgsign=false", "commit-tree", tree, "-m", message];
      if (parent) args.push("-p", parent);
      if (
        isBaseline
        && previousCheckpoint
        && previousCheckpoint !== parent
        && !historyContainsProtectedPaths(repositoryRoot, previousCheckpoint, head)
      ) args.push("-p", previousCheckpoint);
      const commit = git(repositoryRoot, args).trim();
      updateCheckpointRef(repositoryRoot, scopedRef, commit, previousCheckpoint);
      try {
        updateCheckpointRef(repositoryRoot, refName, commit, previousSharedCheckpoint);
      } catch {
        // The worktree-scoped ref is authoritative; the shared ref remains a compatibility alias.
      }
      return commit;
    } finally {
      removeTemporaryIndex(tmpIndex);
    }
  });
}

/** 一時インデックスからチェックポイントを作業ツリーへ展開し、秘密候補と通常indexには触れない。 */
export function restoreCheckpoint(cwd: string, refName: string, tmpIndex: string): boolean {
  if (!isRepo(cwd)) return false;
  const repositoryRoot = git(cwd, ["rev-parse", "--show-toplevel"]).trim();
  return withOperationLock(repositoryRoot, () => {
    ensureNormalIndexUnlocked(repositoryRoot);
    const env = { GIT_INDEX_FILE: tmpIndex };
    try {
      const restoreRef = worktreeRefName(refName);
      git(repositoryRoot, ["read-tree", restoreRef], env);
      removeProtectedPathsFromIndex(repositoryRoot, env);
      const skippedPaths = git(repositoryRoot, ["ls-files", "-z", "-v", "--cached"])
        .split("\0")
        .filter((entry) => entry.startsWith("S "))
        .map((entry) => entry.slice(2));
      removePathsFromIndex(repositoryRoot, env, skippedPaths);
      assertRestorePathsCompatible(repositoryRoot, env);
      const prefix = repositoryRoot.replaceAll("\\", "/");
      git(repositoryRoot, ["checkout-index", "--all", "--force", `--prefix=${prefix}/`], env);
      return true;
    } finally {
      removeTemporaryIndex(tmpIndex);
    }
  });
}
