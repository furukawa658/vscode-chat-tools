export interface LocalCodeReference {
  relativePath: string;
  startLine: number;
  endLine?: number;
}

export interface SlideBlock {
  type: string;
  level?: number;
}

export interface TextReplacement {
  startOffset: number;
  endOffset: number;
  text: string;
}

export function minimalTextReplacement(before: string, after: string): TextReplacement | undefined {
  if (before === after) return undefined;
  let startOffset = 0;
  const sharedLength = Math.min(before.length, after.length);
  while (startOffset < sharedLength && before[startOffset] === after[startOffset]) startOffset += 1;

  let suffixLength = 0;
  while (suffixLength < sharedLength - startOffset
    && before[before.length - suffixLength - 1] === after[after.length - suffixLength - 1]) {
    suffixLength += 1;
  }

  return {
    startOffset,
    endOffset: before.length - suffixLength,
    text: after.slice(startOffset, after.length - suffixLength),
  };
}

export function parseLocalCodeReference(href: string): LocalCodeReference | undefined {
  if (/^(?:https?:|mailto:|data:)/i.test(href)) return undefined;
  const [rawPath, fragment] = href.split("#", 2);
  if (!rawPath) return undefined;
  if (!fragment) return { relativePath: rawPath, startLine: 1 };
  const match = fragment.match(/^L(\d+)(?:-L?(\d+))?$/i);
  if (!match) return undefined;
  const startLine = Number(match[1]);
  const endLine = match[2] ? Number(match[2]) : startLine + 20;
  if (startLine < 1 || endLine < startLine) return undefined;
  return { relativePath: rawPath, startLine, endLine };
}

export function buildSlideIndexes(blocks: SlideBlock[]): number[] {
  const indexes: number[] = [];
  let slide = 0;
  let hasContent = false;
  for (const block of blocks) {
    if (block.type === "rule") {
      if (hasContent) slide += 1;
      indexes.push(-1);
      hasContent = false;
      continue;
    }
    if (block.type === "heading" && block.level === 2 && hasContent) slide += 1;
    indexes.push(slide);
    hasContent = true;
  }
  return indexes;
}

export function sanitizeMermaidOutput(value: string): string {
  return value
    .replace(/^```(?:mermaid)?\s*/i, "")
    .replace(/```\s*$/i, "")
    .trim();
}
