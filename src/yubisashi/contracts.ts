import ts from "typescript";
import type { BoundaryCandidate, BoundaryPoint } from "./extractor";

export type ContractLayer = "typescript" | "openapi" | "csharp" | "database";
export type ConstraintKind = "minimum" | "maximum" | "minLength" | "maxLength" | "minItems" | "maxItems" | "precision";

export interface ContractBound {
  layer: ContractLayer;
  domainKey: string;
  property: string;
  kind: ConstraintKind;
  value: number;
  expression: string;
  file?: string;
  line?: number;
}

export interface ContractDrift {
  domainKey: string;
  kind: ConstraintKind;
  layers: ContractBound[];
  values: number[];
  message: string;
}

export function normalizeDomainKey(value: string): string {
  return value
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .replace(/[^a-zA-Z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .toLowerCase();
}

function lineNumberAt(text: string, offset: number): number {
  return text.slice(0, offset).split(/\r?\n/).length;
}

export function extractOpenApiBounds(text: string, file = "openapi.yaml"): ContractBound[] {
  if (text.trim().startsWith("{")) {
    const parsed = JSON.parse(text) as Record<string, unknown>;
    return extractOpenApiObject(parsed, file);
  }
  const results: ContractBound[] = [];
  const lines = text.split(/\r?\n/);
  let property = "";
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index];
    const propertyMatch = line.match(/^\s{6,}([A-Za-z][A-Za-z0-9_-]*):\s*$/);
    if (propertyMatch) property = propertyMatch[1];
    const boundMatch = line.match(/^\s+(minimum|maximum|minLength|maxLength|minItems|maxItems):\s*(-?\d+(?:\.\d+)?)\s*(?:#.*)?$/);
    if (boundMatch && property) results.push({
      layer: "openapi",
      domainKey: normalizeDomainKey(property),
      property,
      kind: boundMatch[1] as ConstraintKind,
      value: Number(boundMatch[2]),
      expression: line.trim(),
      file,
      line: index + 1,
    });
  }
  return results;
}

function extractOpenApiObject(root: Record<string, unknown>, file: string): ContractBound[] {
  const results: ContractBound[] = [];
  const visit = (node: unknown, path: string[]) => {
    if (!node || typeof node !== "object") return;
    for (const [key, value] of Object.entries(node as Record<string, unknown>)) {
      if (["minimum", "maximum", "minLength", "maxLength", "minItems", "maxItems"].includes(key) && typeof value === "number") {
        const property = path[path.length - 1] ?? "unknown";
        results.push({ layer: "openapi", domainKey: normalizeDomainKey(property), property, kind: key as ConstraintKind, value, expression: `${key}: ${value}`, file });
      }
      visit(value, [...path, key]);
    }
  };
  visit(root, []);
  return results;
}

export function extractCSharpBounds(text: string, file = "model.cs"): ContractBound[] {
  const results: ContractBound[] = [];
  const rules: Array<[RegExp, ConstraintKind]> = [
    [/RuleFor\s*\(\s*\w+\s*=>\s*\w+\.([A-Za-z_]\w*)\s*\)\.GreaterThanOrEqualTo\s*\(\s*(-?\d+(?:\.\d+)?)\s*\)/g, "minimum"],
    [/RuleFor\s*\(\s*\w+\s*=>\s*\w+\.([A-Za-z_]\w*)\s*\)\.GreaterThan\s*\(\s*(-?\d+(?:\.\d+)?)\s*\)/g, "minimum"],
    [/RuleFor\s*\(\s*\w+\s*=>\s*\w+\.([A-Za-z_]\w*)\s*\)\.LessThanOrEqualTo\s*\(\s*(-?\d+(?:\.\d+)?)\s*\)/g, "maximum"],
    [/RuleFor\s*\(\s*\w+\s*=>\s*\w+\.([A-Za-z_]\w*)\s*\)\.LessThan\s*\(\s*(-?\d+(?:\.\d+)?)\s*\)/g, "maximum"],
    [/RuleFor\s*\(\s*\w+\s*=>\s*\w+\.([A-Za-z_]\w*)\s*\)\.MinimumLength\s*\(\s*(\d+)\s*\)/g, "minLength"],
    [/RuleFor\s*\(\s*\w+\s*=>\s*\w+\.([A-Za-z_]\w*)\s*\)\.MaximumLength\s*\(\s*(\d+)\s*\)/g, "maxLength"],
    [/Property\s*\(\s*\w+\s*=>\s*\w+\.([A-Za-z_]\w*)\s*\)\.HasMaxLength\s*\(\s*(\d+)\s*\)/g, "maxLength"],
  ];
  for (const [pattern, kind] of rules) {
    for (const match of text.matchAll(pattern)) {
      results.push({ layer: "csharp", domainKey: normalizeDomainKey(match[1]), property: match[1], kind, value: Number(match[2]), expression: match[0], file, line: lineNumberAt(text, match.index ?? 0) });
    }
  }
  for (const match of text.matchAll(/\[(?:Range)\s*\(\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*\)\]\s*public\s+[^\s]+\s+([A-Za-z_]\w*)/g)) {
    const property = match[3];
    results.push({ layer: "csharp", domainKey: normalizeDomainKey(property), property, kind: "minimum", value: Number(match[1]), expression: match[0], file, line: lineNumberAt(text, match.index ?? 0) }, { layer: "csharp", domainKey: normalizeDomainKey(property), property, kind: "maximum", value: Number(match[2]), expression: match[0], file, line: lineNumberAt(text, match.index ?? 0) });
  }
  for (const match of text.matchAll(/\[StringLength\s*\(\s*(\d+)\s*(?:,\s*MinimumLength\s*=\s*(\d+)\s*)?\)\]\s*public\s+[^\s]+\s+([A-Za-z_]\w*)/g)) {
    const property = match[3];
    results.push({ layer: "csharp", domainKey: normalizeDomainKey(property), property, kind: "maxLength", value: Number(match[1]), expression: match[0], file, line: lineNumberAt(text, match.index ?? 0) });
    if (match[2]) results.push({ layer: "csharp", domainKey: normalizeDomainKey(property), property, kind: "minLength", value: Number(match[2]), expression: match[0], file, line: lineNumberAt(text, match.index ?? 0) });
  }
  for (const match of text.matchAll(/Property\s*\(\s*\w+\s*=>\s*\w+\.([A-Za-z_]\w*)\s*\)\.HasPrecision\s*\(\s*(\d+)\s*,\s*(\d+)\s*\)/g)) {
    const precision = Number(match[2]);
    const scale = Number(match[3]);
    if (precision < 1 || scale < 0 || scale > precision) continue;
    const maximum = 10 ** (precision - scale) - 10 ** -scale;
    if (Number.isFinite(maximum) && Number.isSafeInteger(Math.trunc(maximum))) {
      results.push({ layer: "csharp", domainKey: normalizeDomainKey(match[1]), property: match[1], kind: "maximum", value: Number(maximum.toFixed(scale)), expression: match[0], file, line: lineNumberAt(text, match.index ?? 0) });
    }
  }
  return results;
}

export function extractSqlBounds(text: string, file = "migration.sql"): ContractBound[] {
  const results: ContractBound[] = [];
  const lengthPattern = /([A-Za-z_][A-Za-z0-9_]*)\s+(?:VAR)?(?:N)?CHAR\s*\(\s*(\d+)\s*\)/gi;
  for (const match of text.matchAll(lengthPattern)) {
    results.push({ layer: "database", domainKey: normalizeDomainKey(match[1]), property: match[1], kind: "maxLength", value: Number(match[2]), expression: match[0], file, line: lineNumberAt(text, match.index ?? 0) });
  }
  const decimalPattern = /([A-Za-z_][A-Za-z0-9_]*)\s+DECIMAL\s*\(\s*(\d+)\s*,\s*(\d+)\s*\)/gi;
  for (const match of text.matchAll(decimalPattern)) {
    const precision = Number(match[2]);
    const scale = Number(match[3]);
    if (precision < 1 || scale < 0 || scale > precision) continue;
    const maximum = 10 ** (precision - scale) - 10 ** -scale;
    if (Number.isFinite(maximum) && Number.isSafeInteger(Math.trunc(maximum))) {
      results.push({ layer: "database", domainKey: normalizeDomainKey(match[1]), property: match[1], kind: "maximum", value: Number(maximum.toFixed(Number(match[3]))), expression: match[0], file, line: lineNumberAt(text, match.index ?? 0) });
    }
  }
  for (const match of text.matchAll(/CHECK\s*\(\s*([A-Za-z_][A-Za-z0-9_]*)\s*(>=|>|<=|<)\s*(-?\d+(?:\.\d+)?)\s*\)/gi)) {
    const kind: ConstraintKind = match[2] === ">=" || match[2] === ">" ? "minimum" : "maximum";
    results.push({ layer: "database", domainKey: normalizeDomainKey(match[1]), property: match[1], kind, value: Number(match[3]), expression: match[0], file, line: lineNumberAt(text, match.index ?? 0) });
  }
  const efLength = /(?:Property|Columns?)\s*\(\s*(?:\w+\s*=>\s*\w+\.)?"?([A-Za-z_][A-Za-z0-9_]*)"?\s*\)\.HasMaxLength\s*\(\s*(\d+)\s*\)/g;
  for (const match of text.matchAll(efLength)) {
    const property = match[1];
    results.push({ layer: "database", domainKey: normalizeDomainKey(property), property, kind: "maxLength", value: Number(match[2]), expression: match[0], file, line: lineNumberAt(text, match.index ?? 0) });
  }
  return results;
}

export function typescriptBounds(text: string, file = "schema.ts"): ContractBound[] {
  const sourceFile = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const aliases = new Set(["z"]);
  for (const statement of sourceFile.statements) {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier) || statement.moduleSpecifier.text !== "zod") continue;
    const clause = statement.importClause;
    if (clause?.name) aliases.add(clause.name.text);
    if (clause?.namedBindings && ts.isNamespaceImport(clause.namedBindings)) aliases.add(clause.namedBindings.name.text);
    if (clause?.namedBindings && ts.isNamedImports(clause.namedBindings)) {
      for (const element of clause.namedBindings.elements) if (element.propertyName?.text === "z" || (!element.propertyName && element.name.text === "z")) aliases.add(element.name.text);
    }
  }
  const results: ContractBound[] = [];
  const rootType = (expression: ts.Expression): "string" | "array" | "number" | undefined => {
    const visit = (cursor: ts.Expression): "string" | "array" | "number" | undefined => {
      if (!ts.isCallExpression(cursor) || !ts.isPropertyAccessExpression(cursor.expression)) return undefined;
      const receiver = cursor.expression.expression;
      if (ts.isIdentifier(receiver) && aliases.has(receiver.text)) {
        const method = cursor.expression.name.text;
        return method === "string" || method === "array" || method === "number" ? method : undefined;
      }
      return visit(receiver);
    };
    return visit(expression);
  };
  const addChain = (property: string, expression: ts.Expression) => {
    const type = rootType(expression);
    if (!type) return;
    const visitCall = (node: ts.Node) => {
      if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && (node.expression.name.text === "min" || node.expression.name.text === "max")) {
        const argument = node.arguments[0];
        if (argument && ts.isNumericLiteral(argument)) {
          const isLength = type !== "number";
          const kind: ConstraintKind = node.expression.name.text === "min" ? (isLength ? "minLength" : "minimum") : (isLength ? "maxLength" : "maximum");
          results.push({ layer: "typescript", domainKey: normalizeDomainKey(property), property, kind, value: Number(argument.text), expression: node.getText(sourceFile), file, line: sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile)).line + 1 });
        }
      }
      ts.forEachChild(node, visitCall);
    };
    visitCall(expression);
  };
  const visit = (node: ts.Node) => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer) addChain(node.name.text, node.initializer);
    if (ts.isPropertyAssignment(node) && ts.isIdentifier(node.name)) addChain(node.name.text, node.initializer);
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return results;
}

export function extractCSharpBoundaryPoints(text: string, file = "model.cs"): BoundaryPoint[] {
  return extractCSharpBounds(text, file).flatMap((bound) => {
    const start = text.indexOf(bound.expression);
    if (start < 0) return [];
    const values = [bound.value - 1, bound.value, bound.value + 1];
    const valid = (value: number) => bound.kind === "minimum" || bound.kind === "minLength" ? value >= bound.value : value <= bound.value;
    const candidates: BoundaryCandidate[] = values.map((value, index) => {
      const actualLength = Math.max(0, Math.floor(value));
      const isLength = bound.kind === "minLength" || bound.kind === "maxLength";
      const literal = isLength ? JSON.stringify("x".repeat(actualLength)) : String(Number(value.toPrecision(15)));
      return { value: isLength ? `length ${actualLength}` : literal, literal, valid: valid(value), reason: index === 0 ? "below bound" : index === 1 ? "exact bound" : "above bound", kind: isLength ? "string" : "number" };
    });
    const line = bound.line ?? 1;
    const lineStart = text.split(/\r?\n/).slice(0, line - 1).reduce((length, item) => length + item.length + 1, 0);
    const kind = candidates[0].kind;
    return [{ start, end: start + bound.expression.length, line: line - 1, character: Math.max(0, start - lineStart), subject: bound.property, expression: bound.expression, source: "csharp" as const, kind, candidates }];
  });
}

export function detectContractDrift(bounds: ContractBound[]): ContractDrift[] {
  const groups = new Map<string, ContractBound[]>();
  for (const bound of bounds) {
    const key = `${bound.domainKey}:${bound.kind}`;
    const group = groups.get(key) ?? [];
    group.push(bound);
    groups.set(key, group);
  }
  const drifts: ContractDrift[] = [];
  for (const group of groups.values()) {
    const layers = new Set(group.map((bound) => bound.layer));
    const ambiguous = [...layers].some((layer) => group.filter((bound) => bound.layer === layer).length > 1);
    if (ambiguous) continue;
    const values = [...new Set(group.map((bound) => bound.value))];
    if (layers.size < 2 || values.length < 2) continue;
    const [domainKey, kind] = `${group[0].domainKey}:${group[0].kind}`.split(":") as [string, ConstraintKind];
    drifts.push({ domainKey, kind, layers: group, values, message: `${domainKey} ${kind} differs across ${[...layers].join(", ")}: ${values.join(" vs ")}` });
  }
  return drifts;
}
