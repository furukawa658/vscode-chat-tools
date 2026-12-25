import { parse as parseYaml } from "yaml";

export type SectionKey =
  | "outcome" | "current" | "expected" | "acceptance" | "scope" | "outOfScope"
  | "verification" | "environment" | "unknowns" | "assumptions" | "facts" | "compatibility";

export interface Line {
  text: string;
  code: boolean;
  heading: boolean;
  keys: SectionKey[];
}

export interface Item {
  statement: string;
  details: string[];
  cells?: string[];
}

export interface ParsedDocument {
  lines: Line[];
  headings: string[];
}

// 上ほど優先する。「対象外」「対象環境」は「対象」より先に判定する
const HEADING_PATTERNS: [SectionKey, RegExp][] = [
  ["compatibility", /互換|compatib|breaking changes?/i],
  ["environment", /環境|プラットフォーム|environments?|platforms?/i],
  ["outOfScope", /対象外|非対象|範囲外|スコープ外|非スコープ|対象にしない|変更しない|やらないこと|しないこと|out[ -]of[ -]scope|not in[ -]scope|non[ -]?goals?/i],
  ["unknowns", /未確定|未決|要確認|確認事項|不明点|open questions?|unknowns?/i],
  ["verification", /(?:条件|基準)の(?:確認|検証)/],
  ["acceptance", /完了条件|完了の定義|受け?入れ?(条件|基準)|acceptance|definition of done|done when/i],
  ["verification", /確認方法|検証|テスト方法|verification|how to (test|verify)|test plan|evidence/i],
  ["assumptions", /前提|仮定|着手条件|assumptions?|prerequisites?/i],
  ["facts", /事実|確認済み|facts?\b/i],
  ["current", /現状|現在の(状態|動き|挙動)|課題|問題|current|problem|actual/i],
  ["expected", /期待|あるべき|変更後|対応方針|対応内容|expected|desired|proposal|solution/i],
  ["outcome", /目的|背景|概要|ゴール|goal|purpose|outcome|summary|background|motivation|why/i],
  ["scope", /対象|範囲|スコープ|変更してよい|変更する|scope/i],
];

export const PLACEHOLDER = /（要記入[^）]{0,200}）|\(to be filled[^)]{0,200}\)|_No response_/gi;
const MAX_FRONT_MATTER = 64 * 1024;

export function splitFrontMatter(text: string): { title?: string; body: string } {
  const match = /^\uFEFF?---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(text);
  if (!match || match[1].length > MAX_FRONT_MATTER) return { body: text };
  let title: string | undefined;
  try {
    const data = parseYaml(match[1], { maxAliasCount: 10, uniqueKeys: false }) as unknown;
    // 区切り線に挟まれた本文は front matter とみなさない
    if (typeof data !== "object" || data === null || Array.isArray(data)) return { body: text };
    const candidate = (data as { title?: unknown }).title;
    if (typeof candidate === "string") title = candidate.trim();
  } catch {
    return { body: text };
  }
  return { title, body: text.slice(match[0].length) };
}

export function headingKey(heading: string): SectionKey | undefined {
  return HEADING_PATTERNS.find(([, pattern]) => pattern.test(heading))?.[0];
}

// 正規表現の後戻りで hook が時間切れ（fail-open）にならないよう線形に処理する
function stripClosingHashes(value: string): string {
  let end = value.length;
  while (end > 0 && "# \t".includes(value[end - 1])) end -= 1;
  return value.slice(0, end).trim();
}

/** インラインコード内の <!-- は残して HTML コメントを除く */
function stripComments(line: string, state: { open: boolean }): string {
  let output = "";
  let index = 0;
  const marker = /<!--|`+/g;
  while (index < line.length) {
    if (state.open) {
      const end = line.indexOf("-->", index);
      if (end < 0) return output;
      state.open = false;
      index = end + 3;
      continue;
    }
    marker.lastIndex = index;
    const found = marker.exec(line);
    if (!found) return output + line.slice(index);
    output += line.slice(index, found.index);
    index = found.index + found[0].length;
    if (found[0] === "<!--") {
      state.open = true;
      continue;
    }
    const close = found[0].length <= 3 ? line.indexOf(found[0], index) : -1;
    const end = close < 0 ? index : close + found[0].length;
    output += line.slice(found.index, end);
    index = end;
  }
  return output;
}

export function parseDocument(body: string): ParsedDocument {
  const source = body.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").split("\n");
  const comment = { open: false };
  const lines: Line[] = [];
  const headings: string[] = [];
  const stack: { level: number; key?: SectionKey }[] = [];
  let fence: string | undefined;

  for (const raw of source) {
    const text = fence ? raw : stripComments(raw, comment);
    const marker = /^\s*(`{3,}|~{3,})/.exec(text)?.[1];
    const keys = stack.flatMap((entry) => entry.key ?? []);
    if (fence) {
      lines.push({ text, code: true, heading: false, keys });
      if (marker && marker[0] === fence[0] && marker.length >= fence.length) fence = undefined;
      continue;
    }
    if (marker) {
      fence = marker;
      lines.push({ text, code: true, heading: false, keys });
      continue;
    }
    const atx = /^ {0,3}(#{1,6})[ \t]+(\S[\s\S]*)?$/.exec(text);
    const bold = atx ? null : /^\s*\*\*([^*]{1,40})\*\*\s*(?:[:：]\s*)?$/.exec(text.trim());
    if (atx || bold) {
      const level = atx ? atx[1].length : 7;
      const title = atx ? stripClosingHashes(atx[2] ?? "") : bold![1].trim();
      while (stack.length && stack[stack.length - 1].level >= level) stack.pop();
      stack.push({ level, key: headingKey(title) });
      headings.push(title);
      lines.push({ text: title, code: false, heading: true, keys: stack.flatMap((entry) => entry.key ?? []) });
      continue;
    }
    lines.push({ text, code: false, heading: false, keys });
  }
  return { lines, headings };
}

/** 直近の見出しに対応する区分。子見出しが未分類なら親を引き継ぐ */
export function sectionOf(line: Line): SectionKey | undefined {
  return line.keys[line.keys.length - 1];
}

export function sectionLines(document: ParsedDocument, key: SectionKey): Line[] {
  return document.lines.filter((line) => !line.heading && sectionOf(line) === key);
}

export function hasContent(document: ParsedDocument, key: SectionKey): boolean {
  return sectionLines(document, key).some((line) => {
    const rest = line.text.replace(PLACEHOLDER, "").trim().replace(/^(?:[-*+]|\d+[.)])/, "").trim().replace(/^\[[ xX]?\]/, "");
    return !/^[\s|:\-]*$/.test(rest) && !/^\s*\|\s*(条件|完了条件|環境|criterion|environment)\s*\|/i.test(line.text);
  });
}

export function tableCells(text: string): string[] | undefined {
  if (!/^\s*\|.*\|\s*$/.test(text)) return undefined;
  return text.trim().slice(1, -1).split(/(?<!\\)\|/).map((cell) => cell.trim().replace(/\\\|/g, "|"));
}

/** 箇条書き・表の行・段落を項目として取り出す */
export function items(lines: Line[]): Item[] {
  const content = lines.filter((line) => !line.code);
  const list: Item[] = [];
  const bullet = /^(\s*)(?:[-*+]|\d+[.)])\s+([\s\S]*)$/;
  const indents = content.flatMap((line) => bullet.exec(line.text)?.[1].length ?? []);
  const top = indents.reduce((minimum, indent) => Math.min(minimum, indent), indents[0] ?? 0);
  let tableRow = 0;
  let current: Item | undefined;

  for (const line of content) {
    const cells = tableCells(line.text);
    if (cells) {
      tableRow += 1;
      current = undefined;
      if (tableRow > 2 && cells[0]) list.push({ statement: cells[0], details: cells.slice(1), cells });
      continue;
    }
    tableRow = 0;
    const match = bullet.exec(line.text);
    if (match && match[1].length <= top) {
      const statement = match[2].replace(/^\[[ xX]?\]\s*/, "").trim();
      current = statement ? { statement, details: [] } : undefined;
      if (current) list.push(current);
      continue;
    }
    const text = line.text.trim();
    if (!text) continue;
    if (current && /^\s/.test(line.text)) current.details.push(text.replace(/^(?:[-*+]|\d+[.)])\s+/, ""));
    else if (!indents.length) list.push({ statement: text, details: [] });
  }
  return list;
}
