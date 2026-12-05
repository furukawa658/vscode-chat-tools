import type { FastmdBlock } from "./wasm";

export interface LineHunk {
  startLine: number;
  endLine: number;
  headStartLine: number;
  headEndLine: number;
  type: "added" | "modified";
  originalText: string;
}

export interface ExternalBlockChange {
  index: number;
  previousBlock?: FastmdBlock;
}

export function computeLineHunks(headText: string, currentText: string): LineHunk[] {
  const normalizedHead = headText.replace(/\r\n/g, "\n").replace(/\n$/, "");
  const normalizedCurrent = currentText.replace(/\r\n/g, "\n").replace(/\n$/, "");
  const oldLines = normalizedHead.length === 0 ? [] : normalizedHead.split("\n");
  const newLines = normalizedCurrent.length === 0 ? [] : normalizedCurrent.split("\n");
  if (oldLines.length * newLines.length > 4_000_000) {
    return [{
      startLine: 0,
      endLine: Math.max(0, newLines.length - 1),
      headStartLine: 0,
      headEndLine: Math.max(0, oldLines.length - 1),
      type: "modified",
      originalText: headText,
    }];
  }

  const table = Array.from({ length: oldLines.length + 1 }, () => new Uint32Array(newLines.length + 1));
  for (let oldIndex = oldLines.length - 1; oldIndex >= 0; oldIndex -= 1) {
    for (let newIndex = newLines.length - 1; newIndex >= 0; newIndex -= 1) {
      table[oldIndex][newIndex] = oldLines[oldIndex] === newLines[newIndex]
        ? table[oldIndex + 1][newIndex + 1] + 1
        : Math.max(table[oldIndex + 1][newIndex], table[oldIndex][newIndex + 1]);
    }
  }

  const hunks: LineHunk[] = [];
  let oldIndex = 0;
  let newIndex = 0;
  while (oldIndex < oldLines.length || newIndex < newLines.length) {
    if (oldIndex < oldLines.length && newIndex < newLines.length && oldLines[oldIndex] === newLines[newIndex]) {
      oldIndex += 1;
      newIndex += 1;
      continue;
    }
    const oldStart = oldIndex;
    const newStart = newIndex;
    while (oldIndex < oldLines.length || newIndex < newLines.length) {
      if (oldIndex < oldLines.length && newIndex < newLines.length && oldLines[oldIndex] === newLines[newIndex]) break;
      if (oldIndex < oldLines.length && (newIndex === newLines.length || table[oldIndex + 1][newIndex] >= table[oldIndex][newIndex + 1])) {
        oldIndex += 1;
      } else {
        newIndex += 1;
      }
    }
    hunks.push({
      startLine: newStart,
      endLine: Math.max(newStart - 1, newIndex - 1),
      headStartLine: oldStart,
      headEndLine: Math.max(oldStart - 1, oldIndex - 1),
      type: oldStart === oldIndex ? "added" : "modified",
      originalText: oldLines.slice(oldStart, oldIndex).join("\n"),
    });
  }
  return hunks;
}

export function hunkOverlapsBlock(hunk: LineHunk, block: { startLine?: number; endLine?: number }): boolean {
  const startLine = typeof block.startLine === "number" ? block.startLine : -1;
  const endLine = typeof block.endLine === "number" ? block.endLine : -1;
  if (startLine < 0 || endLine < 0) return false;
  if (hunk.endLine < hunk.startLine) return hunk.startLine >= startLine && hunk.startLine <= endLine + 1;
  return hunk.startLine <= endLine && hunk.endLine >= startLine;
}

function contentKey(block: FastmdBlock | undefined): string {
  if (!block) return "";
  const { startLine: _startLine, endLine: _endLine, ...content } = block;
  return JSON.stringify(content);
}

export function externalBlockChanges(previous: FastmdBlock[], next: FastmdBlock[]): ExternalBlockChange[] {
  const changes: ExternalBlockChange[] = [];
  const length = Math.max(previous.length, next.length);
  for (let index = 0; index < length; index += 1) {
    if (contentKey(previous[index]) !== contentKey(next[index])) {
      changes.push({ index, previousBlock: previous[index] });
    }
  }
  return changes;
}
