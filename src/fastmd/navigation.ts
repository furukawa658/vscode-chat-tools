export interface HeadingBlock {
  type: string;
  level?: number;
  text?: string;
}

export function sectionRange(blocks: HeadingBlock[], headingIndex: number): [number, number] {
  const heading = blocks[headingIndex];
  if (!heading || heading.type !== "heading") return [headingIndex, headingIndex];
  const level = heading.level ?? 1;
  let end = blocks.length - 1;
  for (let index = headingIndex + 1; index < blocks.length; index += 1) {
    const candidate = blocks[index];
    if (candidate.type === "heading" && (candidate.level ?? 1) <= level) {
      end = index - 1;
      break;
    }
  }
  return [headingIndex, end];
}

export function sectionHiddenIndexes(blocks: HeadingBlock[], collapsed: ReadonlySet<number>): Set<number> {
  const hidden = new Set<number>();
  for (const headingIndex of collapsed) {
    const [, end] = sectionRange(blocks, headingIndex);
    for (let index = headingIndex + 1; index <= end; index += 1) hidden.add(index);
  }
  return hidden;
}

export function activeSectionIndexes(blocks: HeadingBlock[], blockIndex: number): Set<number> {
  if (blockIndex < 0 || blockIndex >= blocks.length) return new Set();
  let headingIndex = -1;
  for (let index = blockIndex; index >= 0; index -= 1) {
    if (blocks[index].type === "heading") {
      headingIndex = index;
      break;
    }
  }
  if (headingIndex < 0) return new Set();
  const [start, end] = sectionRange(blocks, headingIndex);
  return new Set(Array.from({ length: end - start + 1 }, (_, offset) => start + offset));
}

function visualWidth(value: string): number {
  return Array.from(value).reduce((width, character) => width + (/[^\x00-\x7F]/.test(character) ? 2 : 1), 0);
}

function wrapLabel(value: string, maximumWidth: number): string {
  if (value.includes("<br")) return value;
  const chunks: string[] = [];
  let current = "";
  for (const character of value) {
    const next = `${current}${character}`;
    if (current && visualWidth(next) > maximumWidth) {
      chunks.push(current);
      current = character;
    } else {
      current = next;
    }
  }
  if (current) chunks.push(current);
  return chunks.join("<br/>");
}

export function autoFitMermaid(source: string): string {
  const lines = source.replace(/\r\n/g, "\n").split("\n");
  const fixed = lines.map((line) => line.replace(/\b([A-Za-z][A-Za-z0-9_-]*)\[([^\]"]+)\]/g, (_match, id: string, label: string) => {
    const escaped = wrapLabel(label.trim(), 34).replaceAll('"', "'");
    return `${id}["${escaped}"]`;
  }));
  const edgeCount = fixed.filter((line) => /-->|---|==>/.test(line)).length;
  if (edgeCount >= 6) fixed[0] = fixed[0]?.replace(/^(flowchart|graph)\s+(TD|TB)\b/i, "$1 LR") ?? "";
  return fixed.join("\n");
}
