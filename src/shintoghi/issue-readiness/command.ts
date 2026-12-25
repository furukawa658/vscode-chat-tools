export type ShellDialect = "posix" | "powershell";

interface Token {
  value: string;
  dynamic: boolean;
  quoted?: boolean;
}

interface Segment {
  tokens: Token[];
  heredocs: string[];
  nested: string[];
  depth: number;
  end: string;
}

export interface GhIssueInvocation {
  action: "create" | "edit";
  title?: string;
  inlineBody: boolean;
  opaqueArguments: boolean;
  bodyFile?: string;
  bodyFileDynamic: boolean;
  web: boolean;
  editor: boolean;
  template: boolean;
  cwd?: string;
  cwdUnknown: boolean;
  priorCommands: boolean;
}

export interface ParsedCommand {
  invocations: GhIssueInvocation[];
  unparsable: boolean;
}

const MENTIONS_ISSUE_WRITE = /\bissue\b[\s\S]{0,40}?\b(?:create|new|edit)\b/i;

/** open の次の位置から、引用符・heredoc・コメントを読み飛ばして対応する close を探す */
function matching(source: string, from: number, close: ")" | "`", powershell: boolean): number {
  let depth = 1;
  let quote = "";
  const delimiters: string[] = [];
  for (let index = from; index < source.length; index += 1) {
    const char = source[index];
    if (quote) {
      if (char === quote) quote = "";
      continue;
    }
    if (close === "`") {
      if (char === "`") return index;
      continue;
    }
    if (powershell && char === "@" && (source[index + 1] === "'" || source[index + 1] === '"') && source[index + 2] === "\n") {
      const end = source.indexOf(`\n${source[index + 1]}@`, index + 2);
      if (end < 0) return source.length;
      index = end + 2;
    } else if (!powershell && char === "<" && source[index + 1] === "<" && source[index + 2] !== "<" && source[index - 1] !== "<") {
      const match = /^<<-?[ \t]*['"]?\\?([A-Za-z_][\w-]*)['"]?/.exec(source.slice(index, index + 200));
      if (match) {
        delimiters.push(match[1]);
        index += match[0].length - 1;
      }
    } else if (char === "\n" && delimiters.length) {
      let cursor = index + 1;
      while (delimiters.length && cursor < source.length) {
        const end = source.indexOf("\n", cursor);
        const stop = end < 0 ? source.length : end;
        if (source.slice(cursor, stop).replace(/^\t+/, "") === delimiters[0]) delimiters.shift();
        cursor = stop + 1;
      }
      index = cursor - 2;
    } else if (char === "#" && /\s/.test(source[index - 1] ?? " ")) {
      const end = source.indexOf("\n", index);
      index = (end < 0 ? source.length : end) - 1;
    } else if (char === "'" || char === '"') quote = char;
    else if (char === "(") depth += 1;
    else if (char === ")" && --depth === 0) return index;
  }
  return source.length;
}

function tokenize(command: string, dialect: ShellDialect): { segments: Segment[]; unbalanced: boolean } {
  const source = command.replace(/\r\n?/g, "\n");
  const powershell = dialect === "powershell";
  const escape = powershell ? "`" : "\\";
  const segments: Segment[] = [];
  let depth = 0;
  const create = (): Segment => ({ tokens: [], heredocs: [], nested: [], depth, end: "" });
  let segment = create();
  let value = "";
  let started = false;
  let dynamic = false;
  let quoted = false;
  let unbalanced = false;
  // true はコマンドのブロック、false はハッシュテーブル等のリテラル
  const braces: boolean[] = [];
  const heredocs: { delimiter: string; strip: boolean; owner: Segment }[] = [];

  const push = () => {
    if (started) segment.tokens.push({ value, dynamic, quoted });
    value = "";
    started = false;
    dynamic = false;
    quoted = false;
  };
  const split = (end: string) => {
    push();
    if (segment.tokens.length || segment.nested.length || heredocs.some((item) => item.owner === segment)) {
      segment.end = end;
      segments.push(segment);
    }
    segment = create();
  };
  // 置換の中身は別のコマンドとして解析し、元の位置には不明な値を残す
  const substitution = (from: number, close: ")" | "`"): number => {
    const end = matching(source, from, close, powershell);
    segment.nested.push(source.slice(from, end));
    value += "$()";
    started = true;
    dynamic = true;
    return end;
  };

  for (let index = 0; index < source.length; index += 1) {
    const char = source[index];
    const next = source[index + 1];
    if (powershell && char === "@" && (next === "'" || next === '"') && source[index + 2] === "\n" && (!started || value.endsWith("="))) {
      const end = source.indexOf(`\n${next}@`, index + 2);
      if (end < 0) { unbalanced = true; break; }
      const text = source.slice(index + 3, end);
      value += text;
      started = true;
      quoted = true;
      if (next === '"' && text.includes("$")) dynamic = true;
      index = end + 2;
      continue;
    }
    if (char === escape) {
      if (next === "\n") { index += 1; continue; }
      if (next !== undefined) { value += next; started = true; index += 1; }
      continue;
    }
    if (char === "'") {
      let end = index + 1;
      for (;;) {
        end = source.indexOf("'", end);
        if (end < 0 || !(powershell && source[end + 1] === "'")) break;
        end += 2;
      }
      if (end < 0) { unbalanced = true; break; }
      const inner = source.slice(index + 1, end);
      value += powershell ? inner.replaceAll("''", "'") : inner;
      started = true;
      quoted = true;
      index = end;
      continue;
    }
    if (char === '"') {
      started = true;
      quoted = true;
      let closed = false;
      for (index += 1; index < source.length; index += 1) {
        const inner = source[index];
        if (inner === '"') {
          if (powershell && source[index + 1] === '"') { value += '"'; index += 1; continue; }
          closed = true;
          break;
        }
        if (inner === escape && source[index + 1] !== undefined && (powershell || '"\\$`\n'.includes(source[index + 1]))) {
          if (source[index + 1] !== "\n") value += source[index + 1];
          index += 1;
          continue;
        }
        if (inner === "$") {
          dynamic = true;
          if (source[index + 1] === "(") { index = substitution(index + 2, ")"); continue; }
        }
        if (!powershell && inner === "`") { index = substitution(index + 1, "`"); continue; }
        value += inner;
      }
      if (!closed) { unbalanced = true; break; }
      continue;
    }
    if (char === "#" && !started) {
      const end = source.indexOf("\n", index);
      index = (end < 0 ? source.length : end) - 1;
      continue;
    }
    if (powershell && char === "<" && next === "#") {
      const end = source.indexOf("#>", index + 2);
      index = end < 0 ? source.length : end + 1;
      continue;
    }
    if (!powershell && char === "<" && next === "<") {
      if (source[index + 2] === "<") { push(); index += 2; continue; }
      const match = /^<<(-?)[ \t]*(['"]?)\\?([A-Za-z_][\w-]*)\2/.exec(source.slice(index, index + 200));
      if (match) {
        push();
        heredocs.push({ delimiter: match[3], strip: match[1] === "-", owner: segment });
        index += match[0].length - 1;
        continue;
      }
    }
    if (char === "\n") {
      split("\n");
      while (heredocs.length) {
        const heredoc = heredocs.shift()!;
        const body: string[] = [];
        let cursor = index + 1;
        while (cursor < source.length) {
          const end = source.indexOf("\n", cursor);
          const stop = end < 0 ? source.length : end;
          const line = source.slice(cursor, stop);
          index = stop;
          cursor = stop + 1;
          if ((heredoc.strip ? line.replace(/^\t+/, "") : line) === heredoc.delimiter) break;
          body.push(line);
        }
        heredoc.owner.heredocs.push(body.join("\n"));
      }
      continue;
    }
    if (char === "$" && next === "(") { index = substitution(index + 2, ")"); continue; }
    if (char === "$" && next === "{") {
      const end = source.indexOf("}", index + 2);
      if (end > index) { value += source.slice(index, end + 1); started = true; dynamic = true; index = end; continue; }
    }
    if (!powershell && char === "`") { index = substitution(index + 1, "`"); continue; }
    if (char === "(") {
      // コマンドの途中の括弧は引数の式、先頭の括弧はグループ
      if (started || segment.tokens.length) { push(); index = substitution(index + 1, ")"); continue; }
      depth += 1;
      segment = create();
      continue;
    }
    if (char === ")") { split(")"); depth = Math.max(0, depth - 1); segment.depth = depth; continue; }
    if (char === "{") {
      const literal = powershell && source[index - 1] === "@";
      const block = powershell ? !literal : (!started && /\s/.test(next ?? " ")) || source[index - 1] === ")";
      if (literal) braces.push(false);
      if (block) { split("{"); braces.push(true); depth += 1; segment.depth = depth; continue; }
    }
    if (char === "}" && braces.length && (powershell || (!started && /[\s;&|)]/.test(next ?? " ")))) {
      if (braces.pop()) { split("}"); depth = Math.max(0, depth - 1); segment.depth = depth; continue; }
    }
    if (char === "&" && (next === ">" || source[index - 1] === ">")) { value += char; started = true; continue; }
    if (char === ";" || char === "|" || char === "&") {
      if (next === char) { split(char + char); index += 1; } else split(char);
      continue;
    }
    if (/\s/.test(char)) { push(); continue; }
    if (char === "$") dynamic = true;
    value += char;
    started = true;
  }
  split("");
  return { segments, unbalanced };
}

const WRAPPERS = new Set(["env", "sudo", "command", "builtin", "exec", "time", "nohup", "nice", "timeout", "winpty", "wsl", "call", "then", "do", "else", "if", "elif", "while", "until", "!", "xargs", "."]);
const LAUNCHERS = new Set(["start-process", "saps", "start", "start-job", "invoke-command", "find", "ssh", "docker", "watch"]);
const CHANGE_DIRECTORY = new Set(["cd", "pushd", "chdir", "set-location", "sl", "push-location"]);
const HARMLESS = new Set(["export", "set", "unset", "popd", "pop-location", "fi", "done", "try", "catch", "finally"]);
const LITERAL = /^(?:\d+|\$(?:true|false|null)|\$env:\w+|\[[\w.]+\]::\w+)$/i;

/** 値を代入するだけで、ファイルを変えるコマンドを実行しない文 */
function isPlainAssignment(tokens: Token[], dialect: ShellDialect): boolean {
  if (dialect === "posix") return tokens.every((token) => /^[A-Za-z_]\w*\+?=/.test(token.value));
  const [first, second, third] = tokens;
  if (tokens.length === 1) {
    const assigned = /^\$[\w:]+\+?=(.*)$/s.exec(first.value);
    return Boolean(assigned && (first.quoted || LITERAL.test(assigned[1])));
  }
  return tokens.length === 3 && /^(?:\$[\w:]+|\[[\w.]+\]::\w+)$/.test(first.value) && /^\+?=$/.test(second.value)
    && (Boolean(third.quoted) || LITERAL.test(third.value) || /^\[[\w.]+\]::\w+\$\(\)$/.test(third.value));
}

function baseName(value: string): string {
  return value.replaceAll("\\", "/").split("/").pop()!.toLowerCase().replace(/\.(?:exe|cmd|bat)$/, "");
}

function stripPrefixes(tokens: Token[]): Token[] {
  let rest = tokens;
  for (;;) {
    const head = rest[0]?.value;
    if (head === undefined) return rest;
    if (/^[A-Za-z_]\w*\+?=/.test(head) || /^\$[\w:]+=$/.test(head)) rest = rest.slice(1);
    else if (/^\$[\w:]+$/.test(head) && rest[1]?.value === "=") rest = rest.slice(2);
    else if (/^\$[\w:]+=/.test(head)) rest = [{ ...rest[0], value: head.slice(head.indexOf("=") + 1) }, ...rest.slice(1)];
    else if (WRAPPERS.has(baseName(head))) {
      rest = rest.slice(1);
      while (rest[0]?.value.startsWith("-")) rest = rest.slice(1);
      if (baseName(head) === "timeout" && /^\d/.test(rest[0]?.value ?? "")) rest = rest.slice(1);
    } else return rest;
  }
}

const LONG_VALUE_FLAGS = new Set(["title", "body", "body-file", "repo", "assignee", "label", "milestone", "project", "template", "recover", "type", "parent", "blocked-by", "blocking", "hostname", "add-label", "remove-label", "add-assignee", "remove-assignee", "add-project", "remove-project", "add-sub-issue", "remove-sub-issue", "add-blocked-by", "remove-blocked-by", "add-blocking", "remove-blocking"]);
const SHORT_FLAGS: Record<string, { name: string; value: boolean }> = {
  t: { name: "title", value: true },
  b: { name: "body", value: true },
  F: { name: "body-file", value: true },
  R: { name: "repo", value: true },
  a: { name: "assignee", value: true },
  l: { name: "label", value: true },
  m: { name: "milestone", value: true },
  p: { name: "project", value: true },
  T: { name: "template", value: true },
  w: { name: "web", value: false },
  e: { name: "editor", value: false },
};

function readFlags(tokens: Token[]): { flags: Map<string, Token>; positionals: Token[] } {
  const flags = new Map<string, Token>();
  const positionals: Token[] = [];
  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index];
    const text = token.value;
    if (/^\d*>>?$|^<$|^&>$/.test(text)) { index += 1; continue; }
    if (/^\d*>/.test(text) || text.startsWith("&>")) continue;
    if (text.startsWith("--")) {
      const equals = text.indexOf("=");
      const name = text.slice(2, equals < 0 ? undefined : equals);
      if (equals >= 0) flags.set(name, { value: text.slice(equals + 1), dynamic: token.dynamic });
      else if (LONG_VALUE_FLAGS.has(name)) flags.set(name, tokens[++index] ?? { value: "", dynamic: false });
      else flags.set(name, { value: "", dynamic: false });
      continue;
    }
    if (text.length > 1 && text.startsWith("-")) {
      for (let position = 1; position < text.length; position += 1) {
        const flag = SHORT_FLAGS[text[position]];
        if (!flag) continue;
        if (!flag.value) { flags.set(flag.name, { value: "", dynamic: false }); continue; }
        const attached = text.slice(position + 1).replace(/^=/, "");
        flags.set(flag.name, attached ? { value: attached, dynamic: token.dynamic } : tokens[++index] ?? { value: "", dynamic: false });
        break;
      }
      continue;
    }
    positionals.push(token);
  }
  return { flags, positionals };
}

function ghInvocation(tokens: Token[]): Omit<GhIssueInvocation, "cwd" | "cwdUnknown" | "priorCommands"> | undefined {
  const head = tokens[0];
  const direct = baseName(head.value) === "gh";
  if (!direct && !(head.dynamic && head.value.startsWith("$"))) return undefined;
  const { flags, positionals } = readFlags(tokens.slice(1));
  if (positionals[0]?.value !== "issue") return undefined;
  const verb = positionals[1]?.value;
  const action = verb === "create" || verb === "new" ? "create" : verb === "edit" ? "edit" : undefined;
  if (!action || flags.has("help")) return undefined;
  const bodyFile = flags.get("body-file");
  const title = flags.get("title");
  // splatting や展開される変数はフラグを隠せる。フラグの値は対象外
  const extra = positionals.slice(2);
  return {
    action,
    ...(title ? { title: title.value } : {}),
    inlineBody: flags.has("body"),
    opaqueArguments: extra.some((token) => /^@[A-Za-z_]\w*$|^\$@$|\[[@*]\]/.test(token.value) || (action === "create" && token.dynamic)),
    ...(bodyFile ? { bodyFile: bodyFile.value } : {}),
    bodyFileDynamic: Boolean(bodyFile && (bodyFile.dynamic || /^~|[*?\[]/.test(bodyFile.value))),
    web: flags.has("web"),
    editor: flags.has("editor"),
    template: flags.has("template") || flags.has("recover"),
  };
}

interface Walk {
  cwd?: string;
  cwdUnknown: boolean;
  priorCommands: boolean;
}

function walk(command: string, dialect: ShellDialect, state: Walk, result: ParsedCommand, depth: number): void {
  if (depth > 4) {
    if (MENTIONS_ISSUE_WRITE.test(command)) result.unparsable = true;
    return;
  }
  const { segments, unbalanced } = tokenize(command, dialect);
  if (unbalanced && MENTIONS_ISSUE_WRITE.test(command)) {
    result.unparsable = true;
    return;
  }
  for (const segment of segments) {
    for (const nested of segment.nested) {
      if (!nested.trim()) continue;
      const before = result.invocations.length;
      walk(nested, dialect, { ...state }, result, depth + 1);
      // 引数内のコマンドは本体より先に実行され、本文ファイルを書き換えられる
      if (result.invocations.length === before) state.priorCommands = true;
    }
    if (segment.tokens.length && isPlainAssignment(segment.tokens, dialect)) continue;
    const tokens = stripPrefixes(segment.tokens);
    if (!tokens.length) continue;
    const head = baseName(tokens[0].value);

    if (CHANGE_DIRECTORY.has(head)) {
      const target = tokens.slice(1).find((token) => !/^-(?:path|literalpath)$|^\/d$|^--$/i.test(token.value));
      // グループ、パイプ、条件分岐の cd は後続に反映されるとは限らない
      const certain = segment.depth === 0 && ["", ";", "\n", "&&"].includes(segment.end);
      if (!certain || !target || target.dynamic || /^[~-]/.test(target.value)) state.cwdUnknown = true;
      else state.cwd = state.cwd && !/^(?:[A-Za-z]:|[\\/])/.test(target.value) ? `${state.cwd}/${target.value}` : target.value;
      continue;
    }
    if (head === "popd" || head === "pop-location") state.cwdUnknown = true;
    if (HARMLESS.has(head)) continue;

    let script: { text: string; dialect: ShellDialect } | undefined;
    const rest = (from: number) => tokens.slice(from).map((token) => token.value).join(" ");
    if (["bash", "sh", "zsh", "dash"].includes(head)) {
      const flag = tokens.findIndex((token) => /^-[a-z]*c$/.test(token.value));
      if (flag >= 0) script = { text: tokens[flag + 1]?.value ?? "", dialect: "posix" };
      else if (segment.heredocs.length) script = { text: segment.heredocs.join("\n"), dialect: "posix" };
    } else if (head === "pwsh" || head === "powershell") {
      const flag = tokens.findIndex((token) => /^-(?:c|command)$/i.test(token.value));
      if (flag >= 0) script = { text: rest(flag + 1), dialect: "powershell" };
    } else if (head === "cmd") {
      const flag = tokens.findIndex((token) => /^\/[ck]$/i.test(token.value));
      if (flag >= 0) script = { text: rest(flag + 1), dialect: "powershell" };
    } else if (head === "eval") script = { text: rest(1), dialect: "posix" };
    else if (head === "iex" || head === "invoke-expression") script = { text: rest(1), dialect: "powershell" };

    if (script) {
      walk(script.text, script.dialect, { ...state }, result, depth + 1);
    } else {
      const invocation = ghInvocation(tokens);
      if (invocation) {
        result.invocations.push({ ...invocation, ...state });
        continue;
      }
      if (LAUNCHERS.has(head) && /\bgh(?:\.exe)?\b/i.test(rest(1)) && MENTIONS_ISSUE_WRITE.test(rest(1).replace(/[,'"]/g, " "))) result.unparsable = true;
    }
    state.priorCommands = true;
  }
}

export function parseShellCommand(command: string, dialect: ShellDialect): ParsedCommand {
  const result: ParsedCommand = { invocations: [], unparsable: false };
  walk(command, dialect, { cwdUnknown: false, priorCommands: false }, result, 0);
  return result;
}
