import { readFile } from "node:fs/promises";
import { basename, extname, join } from "node:path";
import Parser from "web-tree-sitter";
import { Parser as SqlParser } from "node-sql-parser";
import { computeSpecHash } from "./core";
import type { BusinessRule, ExtractedSpec, ExtractedUnit, SpecField, SpecCategory } from "./types";

interface SourceInput {
  filePath: string;
  code: string;
}

interface ValidationLink {
  targetType: string;
  sourceFile: string;
  fields: Map<string, Partial<Pick<SpecField, "required" | "minLength" | "maxLength" | "rangeMin" | "rangeMax" | "pattern">>>;
  rules: BusinessRule[];
}

interface SqlAstColumn {
  column?: { column?: string };
  definition?: { dataType?: string; length?: number | string };
  nullable?: { type?: string; value?: string };
}

interface SqlAstCreate {
  type?: string;
  keyword?: string;
  table?: Array<{ table?: string }>;
  create_definitions?: SqlAstColumn[];
}

let initialized = false;
const parsers = new Map<string, Parser>();

function normalized(filePath: string): string {
  return filePath.replaceAll("\\", "/");
}

function summaryBefore(code: string, start: number): string | undefined {
  const before = code.slice(0, start);
  const xml = before.match(/(?:^|\n)\s*\/\/\/\s*<summary>\s*([\s\S]*?)\s*\/\/\/\s*<\/summary>\s*$/);
  if (xml) return xml[1].split(/\r?\n/).map((line) => line.replace(/^\s*\/\/\/\s*/, "").trim()).filter(Boolean).join(" ");
  const doc = before.match(/\/\*\*([\s\S]*?)\*\/\s*$/);
  return doc?.[1].split(/\r?\n/).map((line) => line.replace(/^\s*\*?\s?/, "").trim()).filter(Boolean).join(" ") || undefined;
}

async function wasmPath(parserRoot: string, fileName: string): Promise<string> {
  const candidates = [
    join(parserRoot, fileName),
    fileName === "tree-sitter.wasm"
      ? join(parserRoot, "web-tree-sitter", fileName)
      : join(parserRoot, "tree-sitter-wasms", "out", fileName),
  ];
  for (const candidate of candidates) {
    try {
      await readFile(candidate);
      return candidate;
    } catch {
      // Try the next supported package layout.
    }
  }
  throw new Error(`CodeSpec Sync parser WASM not found: ${fileName}`);
}

async function ensureParsers(parserRoot: string): Promise<void> {
  if (initialized) return;
  const runtimeWasm = await wasmPath(parserRoot, "tree-sitter.wasm");
  await Parser.init({ locateFile: () => runtimeWasm });
  for (const [id, wasm] of [
    ["csharp", "tree-sitter-c_sharp.wasm"],
    ["typescript", "tree-sitter-typescript.wasm"],
    ["tsx", "tree-sitter-tsx.wasm"],
  ]) {
    const language = await Parser.Language.load(new Uint8Array(await readFile(await wasmPath(parserRoot, wasm))));
    const parser = new Parser();
    parser.setLanguage(language);
    parsers.set(id, parser);
  }
  initialized = true;
}

function attributeConstraints(text: string): Partial<SpecField> {
  const maxLength = text.match(/(?:MaxLength|StringLength)\(\s*(\d+)/);
  const range = text.match(/Range\(\s*([^,]+)\s*,\s*([^)]+)\s*\)/);
  const pattern = text.match(/RegularExpression\(\s*"([^"]+)"/);
  return {
    maxLength: maxLength ? Number(maxLength[1]) : undefined,
    rangeMin: range?.[1].trim(),
    rangeMax: range?.[2].trim(),
    pattern: pattern?.[1],
  };
}

function cleanCSharpType(text: string): string {
  return text.trim().replace(/\?$/, "");
}

function csharpRequired(rawType: string, declaration: string): boolean {
  if (/\brequired\s+/.test(declaration) || /\[Required\b/.test(declaration)) return true;
  if (rawType.endsWith("?")) return false;
  return /^(?:byte|sbyte|short|ushort|int|uint|long|ulong|decimal|double|float|bool|DateTime|DateOnly|TimeOnly|Guid)$/.test(cleanCSharpType(rawType));
}

function csharpFields(typeNode: Parser.SyntaxNode, code: string): SpecField[] {
  const fields: SpecField[] = [];
  for (const property of typeNode.descendantsOfType("property_declaration")) {
    const name = property.childForFieldName("name")?.text;
    const type = property.childForFieldName("type")?.text;
    if (!name || !type) continue;
    fields.push({
      physicalName: name,
      logicalName: summaryBefore(code, property.startIndex),
      dataType: cleanCSharpType(type),
      required: csharpRequired(type, property.text),
      ...attributeConstraints(property.text),
    });
  }
  if (typeNode.type === "record_declaration") {
    const bodyStart = typeNode.descendantsOfType("declaration_list")[0]?.startIndex ?? Number.POSITIVE_INFINITY;
    for (const parameter of typeNode.descendantsOfType("parameter")) {
      if (parameter.startIndex >= bodyStart) continue;
      const name = parameter.childForFieldName("name")?.text ?? parameter.namedChildren.at(-1)?.text;
      const type = parameter.childForFieldName("type")?.text ?? parameter.firstNamedChild?.text;
      if (!name || !type || fields.some((field) => field.physicalName === name)) continue;
      fields.push({ physicalName: name, dataType: cleanCSharpType(type), required: csharpRequired(type, parameter.text), ...attributeConstraints(parameter.text) });
    }
  }
  return fields;
}

function validationLinks(root: Parser.SyntaxNode, code: string, filePath: string): ValidationLink[] {
  const links: ValidationLink[] = [];
  for (const declaration of root.descendantsOfType("class_declaration")) {
    const base = declaration.descendantsOfType("base_list")[0]?.text ?? declaration.text.slice(0, declaration.text.indexOf("{"));
    const target = base.match(/AbstractValidator\s*<\s*([A-Za-z_]\w*)\s*>/)?.[1];
    if (!target) continue;
    const fields: ValidationLink["fields"] = new Map();
    const rules: BusinessRule[] = [];
    let ruleIndex = 1;
    for (const invocation of declaration.descendantsOfType("invocation_expression")) {
      const functionName = invocation.childForFieldName("function")?.text ?? "";
      if (functionName !== "RuleFor") continue;
      let expression: Parser.SyntaxNode = invocation;
      while (expression.parent && !["expression_statement", "declaration_list", "method_declaration"].includes(expression.parent.type)) {
        expression = expression.parent;
      }
      const context = expression.text;
      const property = context.match(/RuleFor\s*\(\s*\w+\s*=>\s*\w+\.(\w+)\s*\)([\s\S]*?)?\s*;?/i)?.[1];
      if (!property) continue;
      const chain = context.replace(/^[\s\S]*RuleFor\s*\([^)]*\)/, "").replace(/;\s*$/, "").trim();
      const maximum = chain.match(/\.MaximumLength\(\s*(\d+)\s*\)/);
      const minimum = chain.match(/\.MinimumLength\(\s*(\d+)\s*\)/);
      const inclusive = chain.match(/\.InclusiveBetween\(\s*([^,]+)\s*,\s*([^)]+)\s*\)/);
      const update: Partial<SpecField> = {
        required: /\.NotEmpty\(\)|\.NotNull\(\)/.test(chain) ? true : undefined,
        minLength: minimum ? Number(minimum[1]) : undefined,
        maxLength: maximum ? Number(maximum[1]) : undefined,
        rangeMin: inclusive?.[1].trim(),
        rangeMax: inclusive?.[2].trim(),
      };
      fields.set(property, { ...fields.get(property), ...update });
      if (/\.Must\(|\.When\(/.test(chain)) {
        rules.push({ id: `BR-${target}-${String(ruleIndex++).padStart(3, "0")}`, condition: `${property}${chain}`, description: summaryBefore(code, invocation.startIndex) ?? `${property} custom validation` });
      }
    }
    if (fields.size > 0 || rules.length > 0) links.push({ targetType: target, sourceFile: normalized(filePath), fields, rules });
  }
  return links;
}

function endpointFromInvocation(invocation: Parser.SyntaxNode, filePath: string): ExtractedUnit | undefined {
  const functionText = invocation.childForFieldName("function")?.text ?? "";
  const method = functionText.match(/\.Map(Get|Post|Put|Delete|Patch)$/)?.[1]?.toUpperCase();
  if (!method) return undefined;
  const args = invocation.childForFieldName("arguments")?.namedChildren ?? [];
  const path = args[0]?.text.match(/^["`]([^"`]+)["`]$/)?.[1];
  if (!path) return undefined;
  const handler = args.slice(1).map((node) => node.text).join(" ");
  const statuses = new Map<number, string>();
  for (const [pattern, status, description] of [
    [/Results\.Ok|TypedResults\.Ok/, 200, "OK"],
    [/Results\.Created|TypedResults\.Created/, 201, "Created"],
    [/BadRequest|ValidationProblem/, 400, "Bad Request"],
    [/Unauthorized/, 401, "Unauthorized"],
    [/NotFound/, 404, "Not Found"],
  ] as const) if (pattern.test(handler)) statuses.set(status, description);
  if (statuses.size === 0) statuses.set(200, "Response");
  const requestTypes = [...handler.matchAll(/\b([A-Z][A-Za-z0-9_]*)\s+[a-z][A-Za-z0-9_]*\s*[,)]/g)].map((match) => match[1]);
  const responseTypes = [...handler.matchAll(/(?:TypedResults|Results)\.(?:Ok|Created|BadRequest|NotFound)<\s*([A-Za-z0-9_.]+(?:<[^>]+>)?)\s*>/g)].map((match) => match[1]);
  const extracted: ExtractedSpec = {
    endpoint: { method, path, responses: [...statuses].map(([status, description]) => ({ status, description })), requestTypes: [...new Set(requestTypes)], responseTypes: [...new Set(responseTypes)] },
    fields: [],
    rules: [],
  };
  const unitId = `API-${method}-${path.replace(/[^a-zA-Z0-9]+/g, "_").replace(/^_|_$/g, "")}`;
  return { unitId, category: "api", title: `${method} ${path}`, sourceFiles: [normalized(filePath)], extracted, hash: computeSpecHash(extracted) };
}

function stateTransitions(root: Parser.SyntaxNode, filePath: string): ExtractedUnit[] {
  const transitions: NonNullable<ExtractedSpec["stateTransitions"]> = [];
  for (const ifStatement of root.descendantsOfType("if_statement")) {
    const text = ifStatement.text;
    const condition = text.match(/([A-Za-z_]\w*(?:\s*\.\s*[A-Za-z_]\w*)+)\s*==\s*([A-Za-z_]\w*(?:\s*\.\s*[A-Za-z_]\w*)*)/) ?? text.match(/([A-Za-z_]\w*)\s*==\s*([A-Za-z_]\w*(?:\s*\.\s*[A-Za-z_]\w*)*)/);
    if (!condition) continue;
    const stateProperty = condition[1].replaceAll(/\s+/g, "");
    for (const assignment of ifStatement.descendantsOfType("assignment_expression")) {
      const changed = assignment.text.match(/([A-Za-z_]\w*(?:\s*\.\s*[A-Za-z_]\w*)*|[A-Za-z_]\w*)\s*=\s*([A-Za-z_]\w*(?:\s*\.\s*[A-Za-z_]\w*)*)/);
      if (changed && changed[1].replaceAll(/\s+/g, "") === stateProperty) {
        transitions.push({ from: condition[2].replaceAll(/\s+/g, ""), to: changed[2].replaceAll(/\s+/g, ""), trigger: ifStatement.childForFieldName("condition")?.text ?? text.split("{")[0].trim() });
      }
    }
  }
  if (transitions.length === 0) return [];
  const unique = [...new Map(transitions.map((item) => [`${item.from}|${item.to}|${item.trigger}`, item])).values()];
  const name = basename(filePath, extname(filePath)).replace(/[^A-Za-z0-9_]+/g, "_");
  const extracted: ExtractedSpec = { fields: [], rules: [], stateTransitions: unique };
  return [{ unitId: `STATE-${name}`, category: "batch", title: `State transitions: ${name}`, sourceFiles: [normalized(filePath)], extracted, hash: computeSpecHash(extracted) }];
}

function extractCSharpAst(root: Parser.SyntaxNode, code: string, filePath: string): ExtractedUnit[] {
  const units: ExtractedUnit[] = [];
  for (const declaration of root.descendantsOfType(["class_declaration", "record_declaration"])) {
    const typeName = declaration.childForFieldName("name")?.text;
    if (!typeName || !/(Dto|Request|Response|ViewModel|Entity)$/.test(typeName)) continue;
    const category: SpecCategory = typeName.endsWith("Entity") ? "entity" : "screen";
    const extracted: ExtractedSpec = { fields: csharpFields(declaration, code), rules: [] };
    units.push({ unitId: `${category.toUpperCase()}-${typeName}`, category, title: summaryBefore(code, declaration.startIndex) ?? typeName, sourceFiles: [normalized(filePath)], extracted, hash: computeSpecHash(extracted) });
  }
  for (const invocation of root.descendantsOfType("invocation_expression")) {
    const endpoint = endpointFromInvocation(invocation, filePath);
    if (endpoint) units.push(endpoint);
  }
  units.push(...stateTransitions(root, filePath));
  return units;
}

function extractTypeScriptAst(root: Parser.SyntaxNode, code: string, filePath: string): ExtractedUnit[] {
  const units: ExtractedUnit[] = [];
  for (const declaration of root.descendantsOfType("variable_declarator")) {
    const name = declaration.childForFieldName("name")?.text;
    const value = declaration.childForFieldName("value");
    if (!name || !value || !/^z\.object\s*\(/.test(value.text)) continue;
    const fields: SpecField[] = [];
    for (const pair of value.descendantsOfType("pair")) {
      const key = pair.childForFieldName("key")?.text.replace(/^["']|["']$/g, "");
      const chain = pair.childForFieldName("value")?.text;
      if (!key || !chain) continue;
      const dataType = /z\.number/.test(chain) ? "number" : /z\.boolean/.test(chain) ? "boolean" : /z\.date/.test(chain) ? "date" : "string";
      const min = chain.match(/\.min\(\s*(\d+)/);
      const max = chain.match(/\.max\(\s*(\d+)/);
      const regex = chain.match(/\.regex\(\s*\/([^/]+)\//);
      fields.push({
        physicalName: key,
        logicalName: summaryBefore(code, pair.startIndex),
        dataType,
        required: !/\.optional\(\)|\.nullable\(\)/.test(chain),
        minLength: dataType === "string" && min ? Number(min[1]) : undefined,
        maxLength: dataType === "string" && max ? Number(max[1]) : undefined,
        rangeMin: dataType === "number" && min ? min[1] : undefined,
        rangeMax: dataType === "number" && max ? max[1] : undefined,
        pattern: regex?.[1],
      });
    }
    if (fields.length === 0) continue;
    const extracted: ExtractedSpec = { fields, rules: [] };
    units.push({ unitId: `SCREEN-${name}`, category: "screen", title: name, sourceFiles: [normalized(filePath)], extracted, hash: computeSpecHash(extracted) });
  }
  return units;
}

function extractSqlAst(code: string, filePath: string): ExtractedUnit[] {
  const parser = new SqlParser();
  const parsed = parser.astify(code, { database: "TransactSQL" }) as unknown as SqlAstCreate | SqlAstCreate[];
  const statements = Array.isArray(parsed) ? parsed : [parsed];
  return statements.filter((statement) => statement.type === "create" && statement.keyword === "table").map((statement) => {
    const tableName = statement.table?.[0]?.table ?? "unknown";
    const fields: SpecField[] = (statement.create_definitions ?? [])
      .filter((definition) => definition.column?.column && definition.definition?.dataType)
      .map((definition) => {
        const rawLength = definition.definition?.length;
        const length = rawLength === undefined ? undefined : Number(rawLength);
        return {
          physicalName: definition.column!.column!,
          dataType: `${definition.definition!.dataType!.toUpperCase()}${length ? `(${length})` : ""}`,
          required: /not null/i.test(`${definition.nullable?.type ?? ""} ${definition.nullable?.value ?? ""}`),
          maxLength: Number.isFinite(length) ? length : undefined,
        };
      });
    const extracted: ExtractedSpec = { fields, rules: [] };
    return { unitId: `TBL-${tableName}`, category: "entity" as const, title: `Table: ${tableName}`, sourceFiles: [normalized(filePath)], extracted, hash: computeSpecHash(extracted) };
  });
}

export async function extractSourcesWithAst(
  sources: SourceInput[],
  parserRoot: string,
  options: { emitCSharpUnitFiles?: string[] } = {},
): Promise<ExtractedUnit[]> {
  await ensureParsers(parserRoot);
  const csharpRoots: Array<{ source: SourceInput; root: Parser.SyntaxNode }> = [];
  const emitCSharp = options.emitCSharpUnitFiles ? new Set(options.emitCSharpUnitFiles.map(normalized)) : undefined;
  const units: ExtractedUnit[] = [];
  for (const source of sources) {
    const extension = extname(source.filePath).toLowerCase();
    if (extension === ".cs") {
      const tree = parsers.get("csharp")!.parse(source.code);
      csharpRoots.push({ source, root: tree.rootNode });
      if (!emitCSharp || emitCSharp.has(normalized(source.filePath))) units.push(...extractCSharpAst(tree.rootNode, source.code, source.filePath));
    } else if (extension === ".ts" || extension === ".tsx") {
      const tree = parsers.get(extension === ".tsx" ? "tsx" : "typescript")!.parse(source.code);
      units.push(...extractTypeScriptAst(tree.rootNode, source.code, source.filePath));
    } else if (extension === ".sql") {
      units.push(...extractSqlAst(source.code, source.filePath));
    }
  }

  const validators = csharpRoots.flatMap(({ source, root }) => validationLinks(root, source.code, source.filePath));
  for (const unit of units) {
    if (!/Dto$|Request$|Response$|ViewModel$|Entity$/.test(unit.unitId)) continue;
    const typeName = unit.unitId.replace(/^(SCREEN|ENTITY)-/, "");
    const links = validators.filter((link) => link.targetType === typeName);
    for (const link of links) {
      unit.sourceFiles = [...new Set([...unit.sourceFiles, link.sourceFile])];
      for (const field of unit.extracted.fields) {
        const update = link.fields.get(field.physicalName);
        if (update) Object.assign(field, { ...update });
      }
      unit.extracted.rules.push(...link.rules);
    }
    unit.extracted.rules = [...new Map(unit.extracted.rules.map((rule) => [rule.id, rule])).values()];
    unit.hash = computeSpecHash(unit.extracted);
  }
  return units;
}
