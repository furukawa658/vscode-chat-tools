import type { AstSymbol } from "./ast";

export interface DiffHunk {
  filePath: string;
  oldStart: number;
  oldCount: number;
  newStart: number;
  newCount: number;
}

export function parseUnifiedDiff(diff: string): DiffHunk[] {
  const hunks: DiffHunk[] = [];
  let currentFile = "";
  for (const line of diff.split(/\r?\n/)) {
    if (line.startsWith("+++ ")) {
      const path = line.slice(4).split("\t", 1)[0];
      currentFile = path === "/dev/null" ? currentFile : (path.startsWith("b/") ? path.slice(2) : path).replaceAll("\\", "/");
      continue;
    }
    if (!line.startsWith("@@ ") || !currentFile) continue;
    const match = line.match(/^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/);
    if (!match) continue;
    hunks.push({ filePath: currentFile, oldStart: Number(match[1]), oldCount: Number(match[2] ?? 1), newStart: Number(match[3]), newCount: Number(match[4] ?? 1) });
  }
  return hunks;
}

function flatten(symbols: readonly AstSymbol[]): AstSymbol[] {
  return symbols.flatMap((symbol) => [symbol, ...flatten(symbol.children)]);
}

export function changedSymbols(symbols: readonly AstSymbol[], hunks: DiffHunk[]): AstSymbol[] {
  const lines = hunks.flatMap((hunk) => {
    const start = hunk.newCount > 0 ? hunk.newStart : hunk.oldStart;
    const count = Math.max(1, hunk.newCount || hunk.oldCount);
    return Array.from({ length: count }, (_, index) => start + index - 1);
  });
  return flatten(symbols).filter((symbol, index, all) =>
    lines.some((line) => line >= symbol.startLine && line <= symbol.endLine)
    && all.findIndex((candidate) => candidate.name === symbol.name && candidate.startLine === symbol.startLine) === index,
  );
}
