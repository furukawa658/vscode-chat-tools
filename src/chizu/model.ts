import { relative, resolve } from "node:path";

export interface CallerPosition {
  line: number;
  character: number;
}

interface TreeDirectory {
  directories: Map<string, TreeDirectory>;
  files: string[];
}

function directory(): TreeDirectory {
  return { directories: new Map(), files: [] };
}

function normalizeSeparators(value: string): string {
  return value.replaceAll("\\", "/").replace(/^\.\//, "");
}

function insertFile(root: TreeDirectory, filePath: string): void {
  const parts = normalizeSeparators(filePath).split("/").filter(Boolean);
  if (parts.length === 0) return;
  let current = root;
  for (const part of parts.slice(0, -1)) {
    let child = current.directories.get(part);
    if (!child) {
      child = directory();
      current.directories.set(part, child);
    }
    current = child;
  }
  current.files.push(parts.at(-1)!);
}

function descendantFileCount(node: TreeDirectory): number {
  let total = node.files.length;
  for (const child of node.directories.values()) total += descendantFileCount(child);
  return total;
}

function renderDirectory(root: TreeDirectory, prefix: string, depth: number, maxDepth: number): string[] {
  const lines: string[] = [];
  const entries: Array<{ label: string; directory?: TreeDirectory }> = [
    ...[...root.files].sort((left, right) => left.localeCompare(right)).map((label) => ({ label })),
    ...[...root.directories.entries()]
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([label, child]) => ({ label, directory: child })),
  ];

  entries.forEach((entry, index) => {
    const last = index === entries.length - 1;
    const connector = last ? "└─ " : "├─ ";
    const childPrefix = `${prefix}${last ? "   " : "│  "}`;
    if (!entry.directory) {
      lines.push(`${prefix}${connector}${entry.label}`);
      return;
    }

    const fileCount = descendantFileCount(entry.directory);
    if (depth + 1 >= maxDepth) {
      lines.push(`${prefix}${connector}${entry.label}/… (+${fileCount} files)`);
      return;
    }
    lines.push(`${prefix}${connector}${entry.label}/`);
    lines.push(...renderDirectory(entry.directory, childPrefix, depth + 1, maxDepth));
  });
  return lines;
}

export function buildProjectTree(files: string[], maxDepth = 5): string {
  const root = directory();
  for (const file of files) insertFile(root, file);
  return [".", ...renderDirectory(root, "", 0, Math.max(1, maxDepth))].join("\n");
}

export function relativeWorkspacePath(workspaceRoot: string, filePath: string): string {
  const root = resolve(workspaceRoot);
  const target = resolve(filePath);
  const relativePath = relative(root, target);
  if (relativePath === "" ) return ".";
  if (relativePath === ".." || relativePath.startsWith(`..\\`) || relativePath.startsWith("../")) {
    throw new Error(`Path ${filePath} is outside the workspace`);
  }
  return normalizeSeparators(relativePath);
}

export function callerNodeKey(filePath: string, position: CallerPosition): string {
  return `${normalizeSeparators(filePath)}:${position.line}:${position.character}`;
}

export function isCallerCycle(ancestors: ReadonlySet<string>, key: string): boolean {
  return ancestors.has(key);
}

export function extendCallerAncestors(ancestors: ReadonlySet<string>, key: string): Set<string> {
  const next = new Set(ancestors);
  next.add(key);
  return next;
}
