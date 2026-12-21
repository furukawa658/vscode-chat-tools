import { existsSync, realpathSync } from "node:fs";
import { dirname, isAbsolute, relative, resolve, sep } from "node:path";

function isContained(root: string, candidate: string): boolean {
  const path = relative(root, candidate);
  return path === "" || (!path.startsWith(`..${sep}`) && path !== ".." && !isAbsolute(path));
}

export function resolveWorkspacePath(workspaceRoot: string, workspacePath: string): string {
  if (!workspacePath || workspacePath.includes("\0")) throw new Error("Secret Guard path must be a non-empty workspace-relative path.");
  if (isAbsolute(workspacePath)) throw new Error(`Secret Guard path is outside workspace: ${workspacePath}`);

  const root = resolve(workspaceRoot);
  const candidate = resolve(root, workspacePath);
  if (!isContained(root, candidate)) throw new Error(`Secret Guard path is outside workspace: ${workspacePath}`);

  let existing = candidate;
  while (!existsSync(existing) && existing !== dirname(existing)) existing = dirname(existing);
  const realRoot = realpathSync(root);
  const realExisting = realpathSync(existing);
  if (!isContained(realRoot, realExisting)) throw new Error(`Secret Guard path resolves outside workspace: ${workspacePath}`);
  if (existsSync(candidate)) {
    const realCandidate = realpathSync(candidate);
    if (!isContained(realRoot, realCandidate)) throw new Error(`Secret Guard path resolves outside workspace: ${workspacePath}`);
  }
  return candidate;
}
