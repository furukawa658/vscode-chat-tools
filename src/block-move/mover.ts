import { parseTree, type Node as JsonNode, type ParseError as JsonParseError } from "jsonc-parser";
import { isMap, isNode, isSeq, parseDocument, type Node as YamlNode } from "yaml";

export type MoveDirection = "up" | "down";
export type StructuredLanguage = "yaml" | "json" | "jsonc";

export interface MoveResult {
  changed: boolean;
  text: string;
  cursorOffset?: number;
  reason?: string;
}

export interface StructureItem {
  id: string;
  path: string;
  arrayPath: string;
  label: string;
  start: number;
  end: number;
  index: number;
  count: number;
  depth: number;
}

export interface StructureModel {
  items: StructureItem[];
  error?: string;
}

interface BlockRange {
  start: number;
  end: number;
  contentStart: number;
  contentEnd: number;
  commaOffset?: number;
}

interface YamlCandidate {
  children: YamlNode[];
  item: YamlNode;
  range: [number, number, number];
}

function lineStart(source: string, offset: number): number {
  const bounded = Math.max(0, Math.min(offset, source.length));
  const index = source.lastIndexOf("\n", bounded - 1);
  return index < 0 ? 0 : index + 1;
}

function lineEnd(source: string, offset: number): number {
  const bounded = Math.max(0, Math.min(offset, source.length));
  const index = source.indexOf("\n", bounded);
  return index < 0 ? source.length : index + 1;
}

function previousLine(source: string, start: number): [number, number] | undefined {
  if (start <= 0) return undefined;
  const end = start - (start > 1 && source[start - 2] === "\r" ? 2 : 1);
  const previousStart = lineStart(source, end);
  return [previousStart, end];
}

function indentation(line: string): string {
  return line.match(/^\s*/)?.[0] ?? "";
}

function extendLeadingComments(source: string, start: number, marker: RegExp): number {
  let result = start;
  const contentLine = source.slice(start, lineEnd(source, start)).replace(/\r?\n$/, "");
  const requiredIndent = indentation(contentLine);
  let cursor = start;

  while (true) {
    const line = previousLine(source, cursor);
    if (!line) break;
    const text = source.slice(line[0], line[1]);
    if (!text.trim() || indentation(text) !== requiredIndent || !marker.test(text.trim())) break;
    result = line[0];
    cursor = line[0];
  }
  return result;
}

function moveRanges(
  source: string,
  left: BlockRange,
  right: BlockRange,
  manageCommas: boolean,
  cursorOffset: number,
): { text: string; cursorOffset?: number } {
  if (left.end > right.start) return { text: source };
  let leftRaw = source.slice(left.start, left.end);
  let rightRaw = source.slice(right.start, right.end);

  if (manageCommas) {
    if (left.commaOffset !== undefined) {
      const relative = left.commaOffset - left.start;
      leftRaw = leftRaw.slice(0, relative) + leftRaw.slice(relative + 1);
    }
    if (right.commaOffset !== undefined) {
      const relative = right.commaOffset - right.start;
      rightRaw = rightRaw.slice(0, relative) + rightRaw.slice(relative + 1);
    }
    if (right.commaOffset !== undefined) {
      const relative = left.contentEnd - left.start;
      leftRaw = leftRaw.slice(0, relative) + "," + leftRaw.slice(relative);
    }
    if (left.commaOffset !== undefined) {
      const relative = right.contentEnd - right.start;
      rightRaw = rightRaw.slice(0, relative) + "," + rightRaw.slice(relative);
    }
  }

  const middle = source.slice(left.end, right.start);
  const mapCursor = (range: BlockRange, receivesComma: boolean): number => {
    let relative = cursorOffset - range.start;
    if (manageCommas && range.commaOffset !== undefined && cursorOffset > range.commaOffset) relative--;
    if (manageCommas && receivesComma && cursorOffset >= range.contentEnd) relative++;
    return relative;
  };
  let movedOffset: number | undefined;
  if (cursorOffset >= left.start && cursorOffset <= left.end) {
    movedOffset = left.start + rightRaw.length + middle.length + mapCursor(left, right.commaOffset !== undefined);
  } else if (cursorOffset >= right.start && cursorOffset <= right.end) {
    movedOffset = left.start + mapCursor(right, left.commaOffset !== undefined);
  }
  return {
    text: source.slice(0, left.start) + rightRaw + middle + leftRaw + source.slice(right.end),
    cursorOffset: movedOffset,
  };
}

function rangeForYaml(source: string, candidate: YamlCandidate): BlockRange {
  const contentStart = candidate.range[0];
  const contentEnd = candidate.range[2] ?? candidate.range[1];
  const firstLine = lineStart(source, contentStart);
  const start = extendLeadingComments(source, firstLine, /^#/);
  return {
    start,
    end: lineEnd(source, Math.max(contentEnd - 1, contentStart)),
    contentStart,
    contentEnd,
  };
}

function findYamlCandidate(source: string, offset: number): YamlCandidate | undefined {
  const document = parseDocument(source, { keepSourceTokens: true, prettyErrors: true });
  if (document.errors.length > 0 || !document.contents) return undefined;

  let best: YamlCandidate | undefined;
  const consider = (children: YamlNode[], item: YamlNode) => {
    const range = item.range;
    if (!range) return;
    const candidate: YamlCandidate = { children, item, range: [range[0], range[1], range[2]] };
    const block = rangeForYaml(source, candidate);
    if (offset < block.start || offset >= block.end) return;
    const span = block.end - block.start;
    if (!best || span < rangeForYaml(source, best).end - rangeForYaml(source, best).start) {
      best = candidate;
    }
  };
  const visit = (node: unknown) => {
    if (!isNode(node)) return;
    if (isSeq(node)) {
      for (const item of node.items) {
        if (item && isNode(item)) consider(node.items.filter(isNode), item);
        visit(item);
      }
    } else if (isMap(node)) {
      for (const pair of node.items) {
        visit(pair.key);
        visit(pair.value);
      }
    }
  };
  visit(document.contents);
  return best;
}

function moveYaml(source: string, offset: number, direction: MoveDirection): MoveResult {
  const parsed = parseDocument(source, { keepSourceTokens: true, prettyErrors: true });
  if (parsed.errors.length > 0) {
    return { changed: false, text: source, reason: `YAML syntax error: ${parsed.errors[0].message}` };
  }

  const candidate = findYamlCandidate(source, offset);
  if (!candidate) return { changed: false, text: source, reason: "Cursor is not inside a movable YAML block" };
  const index = candidate.children.indexOf(candidate.item);
  const target = direction === "up" ? index - 1 : index + 1;
  if (target < 0 || target >= candidate.children.length) {
    return { changed: false, text: source, reason: "Already at boundary" };
  }
  const nextItem = candidate.children[target];
  const firstCandidate: YamlCandidate = index < target
    ? candidate
    : { children: candidate.children, item: nextItem, range: nextItem.range as [number, number, number] };
  const secondCandidate: YamlCandidate = index < target
    ? { children: candidate.children, item: nextItem, range: nextItem.range as [number, number, number] }
    : candidate;
  const moved = moveRanges(source, rangeForYaml(source, firstCandidate), rangeForYaml(source, secondCandidate), false, offset);
  const check = parseDocument(moved.text, { keepSourceTokens: true, prettyErrors: true });
  if (check.errors.length > 0) {
    return { changed: false, text: source, reason: `YAML validation error after move: ${check.errors[0].message}` };
  }
  return { changed: moved.text !== source, text: moved.text, cursorOffset: moved.cursorOffset };
}

function jsonErrors(source: string): JsonParseError[] {
  const errors: JsonParseError[] = [];
  parseTree(source, errors, { allowTrailingComma: true, disallowComments: false, allowEmptyContent: false });
  return errors;
}

function findJsonItem(
  source: string,
  offset: number,
  root: JsonNode,
): { parent: JsonNode; item: JsonNode; index: number } | undefined {
  let best: { parent: JsonNode; item: JsonNode; index: number; span: number } | undefined;
  const visit = (node: JsonNode) => {
    if (node.type === "array" && node.children) {
      node.children.forEach((item, index) => {
        const block = rangeForJson(source, item);
        if (offset >= block.start && offset < block.end) {
          const span = block.end - block.start;
          if (!best || span < best.span) best = { parent: node, item, index, span };
        }
        visit(item);
      });
      return;
    }
    node.children?.forEach(visit);
  };
  visit(root);
  return best && { parent: best.parent, item: best.item, index: best.index };
}

function rangeForJson(source: string, node: JsonNode): BlockRange {
  const contentStart = node.offset;
  const contentEnd = node.offset + node.length;
  const firstLine = lineStart(source, contentStart);
  const start = extendLeadingComments(source, firstLine, /^(\/\/|\/\*|\*)/);
  const end = lineEnd(source, Math.max(contentEnd - 1, contentStart));
  const trailing = source.slice(contentEnd, end);
  const comma = trailing.match(/^\s*,/);
  return {
    start,
    end,
    contentStart,
    contentEnd,
    commaOffset: comma ? contentEnd + comma[0].length - 1 : undefined,
  };
}

function moveJsonc(source: string, offset: number, direction: MoveDirection, allowComments: boolean): MoveResult {
  const parseErrors: JsonParseError[] = [];
  const root = parseTree(source, parseErrors, { allowTrailingComma: true, disallowComments: !allowComments, allowEmptyContent: false });
  if (!root || parseErrors.length > 0) {
    return { changed: false, text: source, reason: `JSON syntax error at offset ${parseErrors[0]?.offset ?? 0}` };
  }
  const candidate = findJsonItem(source, offset, root);
  if (!candidate) return { changed: false, text: source, reason: "Cursor is not inside a movable JSON block" };
  const targetIndex = direction === "up" ? candidate.index - 1 : candidate.index + 1;
  if (targetIndex < 0 || targetIndex >= candidate.parent.children!.length) {
    return { changed: false, text: source, reason: "Already at boundary" };
  }
  const target = candidate.parent.children![targetIndex];
  const leftNode = candidate.index < targetIndex ? candidate.item : target;
  const rightNode = candidate.index < targetIndex ? target : candidate.item;
  const left = rangeForJson(source, leftNode);
  const right = rangeForJson(source, rightNode);
  if (left.end > right.start) {
    return { changed: false, text: source, reason: "JSON blocks must begin on separate lines" };
  }
  const moved = moveRanges(source, left, right, true, offset);
  const nextErrors = jsonErrors(moved.text);
  if (nextErrors.length > 0) return { changed: false, text: source, reason: "JSON validation error after move" };
  return { changed: moved.text !== source, text: moved.text, cursorOffset: moved.cursorOffset };
}

function pathSegment(source: string, node: JsonNode): string {
  const key = node.children?.[0];
  if (!key) return "?";
  const value = source.slice(key.offset, key.offset + key.length);
  try {
    const parsed = JSON.parse(value);
    return typeof parsed === "string" && /^[A-Za-z_$][\w$]*$/.test(parsed) ? `.${parsed}` : `[${value}]`;
  } catch {
    return `[${JSON.stringify(value)}]`;
  }
}

function itemLabel(source: string, start: number, end: number): string {
  const compact = source.slice(start, end).replace(/\/\/.*$/gm, "").replace(/\s+/g, " ").trim();
  const named = compact.match(/(?:\"(?:name|title|label|id)\"|(?:^|[\s{,])(?:name|title|label|id))\s*:\s*[\"']?([^\"',}\]]+)/i);
  const value = named?.[1]?.trim() || compact;
  return value.length > 72 ? `${value.slice(0, 69)}...` : value;
}

function jsonStructure(source: string, language: "json" | "jsonc"): StructureModel {
  const parseErrors: JsonParseError[] = [];
  const root = parseTree(source, parseErrors, {
    allowTrailingComma: true,
    disallowComments: language !== "jsonc",
    allowEmptyContent: false,
  });
  if (!root || parseErrors.length > 0) {
    return { items: [], error: `JSON syntax error at offset ${parseErrors[0]?.offset ?? 0}` };
  }

  const items: StructureItem[] = [];
  const visit = (node: JsonNode, path: string, depth: number) => {
    if (node.type === "array" && node.children) {
      node.children.forEach((child, index) => {
        const childPath = `${path}[${index}]`;
        items.push({
          id: `${childPath}:${child.offset}`,
          path: childPath,
          arrayPath: path,
          label: itemLabel(source, child.offset, child.offset + child.length),
          start: child.offset,
          end: child.offset + child.length,
          index,
          count: node.children!.length,
          depth,
        });
        visit(child, childPath, depth + 1);
      });
      return;
    }
    if (node.type === "object" && node.children) {
      for (const property of node.children) {
        const value = property.children?.[1];
        if (value) visit(value, `${path}${pathSegment(source, property)}`, depth);
      }
      return;
    }
    node.children?.forEach((child) => visit(child, path, depth));
  };
  visit(root, "$", 0);
  return { items };
}

function yamlStructure(source: string): StructureModel {
  const document = parseDocument(source, { keepSourceTokens: true, prettyErrors: true });
  if (document.errors.length > 0 || !document.contents) {
    return { items: [], error: document.errors[0]?.message ?? "YAML document is empty" };
  }

  const items: StructureItem[] = [];
  const visit = (node: YamlNode, path: string, depth: number) => {
    if (isSeq(node)) {
      const children = node.items.filter(isNode);
      children.forEach((child, index) => {
        const range = child.range;
        if (!range) return;
        const childPath = `${path}[${index}]`;
        items.push({
          id: `${childPath}:${range[0]}`,
          path: childPath,
          arrayPath: path,
          label: itemLabel(source, range[0], range[1]),
          start: range[0],
          end: range[1],
          index,
          count: children.length,
          depth,
        });
        visit(child, childPath, depth + 1);
      });
      return;
    }
    if (isMap(node)) {
      for (const pair of node.items) {
        if (!pair.value || !isNode(pair.value)) continue;
        const keyRange = pair.key && isNode(pair.key) ? pair.key.range : undefined;
        const rawKey = keyRange ? source.slice(keyRange[0], keyRange[1]).trim() : "?";
        const childSegment = /^[A-Za-z_$][\w$]*$/.test(rawKey) ? `.${rawKey}` : `[${JSON.stringify(rawKey)}]`;
        visit(pair.value, `${path}${childSegment}`, depth);
      }
    }
  };
  visit(document.contents, "$", 0);
  return { items };
}

export function buildStructureModel(source: string, language: StructuredLanguage): StructureModel {
  return language === "yaml" ? yamlStructure(source) : jsonStructure(source, language);
}

export function moveStructuralBlock(
  source: string,
  offset: number,
  direction: MoveDirection,
  language: StructuredLanguage,
): MoveResult {
  if (offset < 0 || offset > source.length) return { changed: false, text: source, reason: "Cursor offset is out of range" };
  if (language === "yaml") return moveYaml(source, offset, direction);
  return moveJsonc(source, offset, direction, language === "jsonc");
}
