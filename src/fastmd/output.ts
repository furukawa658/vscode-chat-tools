export interface LocalCodeReference {
  relativePath: string;
  startLine: number;
  endLine?: number;
}

export interface SlideBlock {
  type: string;
  level?: number;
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
