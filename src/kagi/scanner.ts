import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

export interface SecretRule {
  type: string;
  pattern: RegExp;
  keyValue?: boolean;
}

export interface CustomConfig {
  extraRules?: { type: string; regex: string; flags?: string }[];
  allowlist?: string[];
}

export interface VaultBridge {
  getOrCreatePlaceholder(secretType: string, rawValue: string): string;
  resolvePlaceholder(placeholder: string): string | null;
}

const MAX_SCAN_BYTES = 2_000_000;
const BUILTIN_RULES: SecretRule[] = [
  { type: "OPENAI_KEY", pattern: /\bsk-(?:proj-|svcacct-)?[A-Za-z0-9_-]{20,}\b/g },
  { type: "ANTHROPIC_KEY", pattern: /\bsk-ant-[A-Za-z0-9_-]{20,}\b/g },
  { type: "AWS_ACCESS_KEY", pattern: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g },
  { type: "GITHUB_TOKEN", pattern: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{36,}\b/g },
  { type: "SLACK_TOKEN", pattern: /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/g },
  { type: "JWT_TOKEN", pattern: /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g },
  { type: "PRIVATE_KEY", pattern: /-----BEGIN (?:RSA |EC |OPENSSH |PGP )?PRIVATE KEY-----[\s\S]*?-----END (?:RSA |EC |OPENSSH |PGP )?PRIVATE KEY-----/g },
  { type: "DB_URI", pattern: /\b(?:postgres|postgresql|mysql|mongodb(?:\+srv)?|redis|mssql):\/\/[^\s"'`]+/gi },
  {
    type: "ENV_SECRET",
    pattern: /((?:API_KEY|SECRET|PASSWORD|PASSWD|TOKEN|ACCESS_KEY|CLIENT_SECRET|CONNECTION_STRING|PRIVATE_KEY)[A-Z0-9_]*\s*[=:]\s*["']?)([^\s"'`,;}{]{8,})(["']?)/gi,
    keyValue: true,
  },
  { type: "EMAIL", pattern: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g },
  { type: "JP_PHONE", pattern: /\b0\d{1,4}-\d{1,4}-\d{4}\b/g },
  { type: "IPV4_PRIVATE", pattern: /\b(?:10\.\d{1,3}|172\.(?:1[6-9]|2\d|3[01])|192\.168)\.\d{1,3}\.\d{1,3}\b/g },
];

function clonePattern(rule: SecretRule): RegExp {
  const flags = rule.pattern.flags.includes("g") ? rule.pattern.flags : `${rule.pattern.flags}g`;
  return new RegExp(rule.pattern.source, flags);
}

function hasUnsafeRegexStructure(source: string): boolean {
  if (/\\(?:[1-9]|k<)/.test(source) || /\(\?(?:=|!|<=|<!)/.test(source)) return true;
  const groups: { hasQuantifier: boolean; hasAlternation: boolean }[] = [];
  let escaped = false;
  let inCharacterClass = false;
  let variableQuantifiers = 0;
  for (let index = 0; index < source.length; index += 1) {
    const character = source[index];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (character === "\\") {
      escaped = true;
      continue;
    }
    if (character === "[") {
      inCharacterClass = true;
      continue;
    }
    if (character === "]" && inCharacterClass) {
      inCharacterClass = false;
      continue;
    }
    if (inCharacterClass) continue;
    if (character === "*" || character === "+" || (character === "?" && !"(*+?{".includes(source[index - 1] ?? ""))) {
      variableQuantifiers += 1;
      if (variableQuantifiers > 1) return true;
    }
    if (character === "{") {
      const closing = source.indexOf("}", index + 1);
      if (closing === -1) continue;
      const bounds = source.slice(index + 1, closing).split(",");
      if (bounds.length > 1 && bounds[1] === "") {
        variableQuantifiers += 1;
        if (variableQuantifiers > 1) return true;
      }
      if (bounds.some((bound) => bound !== "" && Number(bound) > 1_000)) return true;
    }
    if (character === "(") {
      groups.push({ hasQuantifier: false, hasAlternation: false });
      continue;
    }
    if (character === ")") {
      const group = groups.pop();
      if (!group) continue;
      const next = source[index + 1];
      if ((next === "*" || next === "+" || next === "?" || next === "{") && (group.hasQuantifier || group.hasAlternation)) return true;
      const parent = groups.at(-1);
      if (parent && (group.hasQuantifier || group.hasAlternation)) parent.hasQuantifier = true;
      continue;
    }
    const current = groups.at(-1);
    if (!current) continue;
    if (character === "|") current.hasAlternation = true;
    if ((character === "*" || character === "+" || character === "{") || (character === "?" && source[index - 1] !== "(")) current.hasQuantifier = true;
  }
  return groups.length !== 0;
}

function replaceMatches(input: string, rule: SecretRule, replacer: (match: string) => string): string {
  return input.replace(clonePattern(rule), (match: string) => replacer(match));
}

function validateCustomRule(rule: { type: string; regex: string; flags?: string }): SecretRule {
  const type = rule.type.trim().toUpperCase();
  if (!/^[A-Z][A-Z0-9_]{0,31}$/.test(type)) throw new Error(`Invalid Secret Guard secret type: ${rule.type}`);
  if (!rule.regex || rule.regex.length > 500) throw new Error(`Invalid Secret Guard regex length for ${type}.`);
  const flags = rule.flags ?? "";
  if (!/^[gimsu]*$/.test(flags) || new Set(flags).size !== flags.length) throw new Error(`Invalid Secret Guard regex flags for ${type}.`);
  if (hasUnsafeRegexStructure(rule.regex)) throw new Error(`Unsafe Secret Guard regex for ${type}. Use at most one variable repetition and avoid nested repetition, backreferences, and lookarounds.`);
  return { type, pattern: new RegExp(rule.regex, `${flags.replace("g", "")}g`) };
}

function checkSize(input: string): void {
  if (Buffer.byteLength(input, "utf8") > MAX_SCAN_BYTES) throw new Error("Secret Guard input exceeds the 2 MB scan limit.");
}

export function loadWorkspaceRules(workspaceRoot: string): { rules: SecretRule[]; allowlist: Set<string> } {
  const rules = [...BUILTIN_RULES];
  const allowlist = new Set<string>(["localhost", "127.0.0.1", "example.com", "example.co.jp"]);
  const configPath = join(workspaceRoot, ".agent-guardians.json");
  if (!existsSync(configPath)) return { rules, allowlist };

  let parsed: CustomConfig;
  try {
    parsed = JSON.parse(readFileSync(configPath, "utf8")) as CustomConfig;
  } catch (error) {
    throw new Error(`Invalid Secret Guard configuration: ${error instanceof Error ? error.message : String(error)}`);
  }
  for (const rule of parsed.extraRules ?? []) rules.unshift(validateCustomRule(rule));
  for (const item of parsed.allowlist ?? []) allowlist.add(String(item));
  return { rules, allowlist };
}

export function sealText(input: string, workspaceRoot: string, vault: VaultBridge): { sealed: string; count: number } {
  checkSize(input);
  const { rules, allowlist } = loadWorkspaceRules(workspaceRoot);
  let text = input;
  let count = 0;

  for (const rule of rules) {
    if (rule.keyValue) {
      text = text.replace(clonePattern(rule), (full, prefix: string, raw: string, suffix: string) => {
        if (allowlist.has(raw) || raw.startsWith("{{GUARDIAN:")) return full;
        count += 1;
        return `${prefix}${vault.getOrCreatePlaceholder(rule.type, raw)}${suffix}`;
      });
    } else {
      text = replaceMatches(text, rule, (match: string) => {
        if (allowlist.has(match) || match.startsWith("{{GUARDIAN:")) return match;
        count += 1;
        return vault.getOrCreatePlaceholder(rule.type, match);
      });
    }
  }
  return { sealed: text, count };
}

export function auditText(input: string, workspaceRoot: string): { count: number; types: string[] } {
  checkSize(input);
  const { rules, allowlist } = loadWorkspaceRules(workspaceRoot);
  let text = input;
  let count = 0;
  const types = new Set<string>();

  for (const rule of rules) {
    if (rule.keyValue) {
      text = text.replace(clonePattern(rule), (match: string, ...args: unknown[]) => {
        const raw = String(args[1] ?? "");
        if (raw.includes("\0") || allowlist.has(raw) || raw.startsWith("{{GUARDIAN:")) return match;
        count += 1;
        types.add(rule.type);
        return "\u0000".repeat(match.length);
      });
      continue;
    }
    text = replaceMatches(text, rule, (match: string) => {
      if (match.includes("\0") || allowlist.has(match) || match.startsWith("{{GUARDIAN:")) return match;
      count += 1;
      types.add(rule.type);
      return "\u0000".repeat(match.length);
    });
  }
  return { count, types: [...types] };
}

export function unsealText(input: string, vault: VaultBridge): { unsealed: string; unresolved: string[] } {
  checkSize(input);
  const unresolved: string[] = [];
  const unsealed = input.replace(/\{\{GUARDIAN:[A-Z0-9_]+:\d+\}\}/g, (placeholder) => {
    const raw = vault.resolvePlaceholder(placeholder);
    if (raw === null) {
      unresolved.push(placeholder);
      return placeholder;
    }
    return raw;
  });
  return { unsealed, unresolved };
}
