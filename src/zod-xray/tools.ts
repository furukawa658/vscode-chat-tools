import ts from "typescript";
import { scanZodSource, ZodTextEdit } from "./analyzer";

export type LlmProvider = "openai" | "anthropic" | "gemini" | "universal";

interface FieldModel {
  name: string;
  type: "string" | "number" | "integer" | "boolean" | "array" | "object" | "unknown";
  optional: boolean;
  nullable: boolean;
  minimum?: number;
  maximum?: number;
  minLength?: number;
  maxLength?: number;
  enumValues?: string[];
}

interface SchemaModel {
  name: string;
  fields: Map<string, FieldModel>;
  strict: boolean;
  dependencies: Set<string>;
}

function sourceFile(fileName: string, source: string): ts.SourceFile {
  return ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true, fileName.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
}

function zodAliases(file: ts.SourceFile): Set<string> {
  const aliases = new Set<string>();
  for (const statement of file.statements) {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier) || !statement.moduleSpecifier.text.startsWith("zod")) continue;
    const bindings = statement.importClause?.namedBindings;
    if (statement.importClause?.name) aliases.add(statement.importClause.name.text);
    if (bindings && ts.isNamespaceImport(bindings)) aliases.add(bindings.name.text);
    if (bindings && ts.isNamedImports(bindings)) {
      for (const element of bindings.elements) if ((element.propertyName?.text ?? element.name.text) === "z") aliases.add(element.name.text);
    }
  }
  return aliases;
}

function aliasPattern(aliases: Set<string>): string {
  return [...aliases].map((alias) => alias.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
}

function declarations(file: ts.SourceFile): Map<string, ts.Expression> {
  const result = new Map<string, ts.Expression>();
  for (const statement of file.statements) {
    if (!ts.isVariableStatement(statement)) continue;
    for (const declaration of statement.declarationList.declarations) {
      if (ts.isIdentifier(declaration.name) && declaration.initializer) result.set(declaration.name.text, declaration.initializer);
    }
  }
  return result;
}

function numericMethod(node: ts.Node, method: string, file: ts.SourceFile): number | undefined {
  const matches = node.getText(file).match(new RegExp(`\\.${method}\\s*\\(\\s*(-?\\d+(?:\\.\\d+)?)\\s*\\)`));
  return matches ? Number(matches[1]) : undefined;
}

function fieldModel(node: ts.Expression, name: string, file: ts.SourceFile, aliases: Set<string>): FieldModel {
  const text = node.getText(file);
  const prefix = `(?:${aliasPattern(aliases)})`;
  let type: FieldModel["type"] = "unknown";
  if (new RegExp(`\\b${prefix}\\.string\\s*\\(`).test(text)) type = "string";
  else if (new RegExp(`\\b${prefix}\\.number\\s*\\(`).test(text)) type = /\.int\s*\(/.test(text) ? "integer" : "number";
  else if (new RegExp(`\\b${prefix}\\.boolean\\s*\\(`).test(text)) type = "boolean";
  else if (new RegExp(`\\b${prefix}\\.array\\s*\\(|\\.array\\s*\\(`).test(text)) type = "array";
  else if (new RegExp(`\\b${prefix}\\.object\\s*\\(`).test(text)) type = "object";
  const enumMatch = text.match(new RegExp(`\\b${prefix}\\.enum\\s*\\(\\s*\\[([^\\]]*)\\]`));
  return {
    name,
    type,
    optional: /\.optional\s*\(/.test(text) || /\.nullish\s*\(/.test(text) || /\.default\s*\(/.test(text),
    nullable: /\.nullable\s*\(/.test(text) || /\.nullish\s*\(/.test(text),
    minimum: numericMethod(node, "min", file),
    maximum: numericMethod(node, "max", file),
    minLength: type === "string" ? numericMethod(node, "min", file) : undefined,
    maxLength: type === "string" ? numericMethod(node, "max", file) : undefined,
    enumValues: enumMatch ? [...enumMatch[1].matchAll(/["']([^"']+)["']/g)].map((match) => match[1]) : undefined,
  };
}

function propertyEntries(argument: ts.Expression | undefined, file: ts.SourceFile, aliases: Set<string>): Array<[string, FieldModel]> {
  if (!argument || !ts.isObjectLiteralExpression(argument)) return [];
  return argument.properties.filter(ts.isPropertyAssignment).map((property) => {
    const name = ts.isIdentifier(property.name) || ts.isStringLiteral(property.name) ? property.name.text : property.name.getText(file);
    return [name, fieldModel(property.initializer, name, file, aliases)] as [string, FieldModel];
  });
}

function modelExpression(name: string, expression: ts.Expression, declarationMap: Map<string, ts.Expression>, file: ts.SourceFile, aliases: Set<string>, visiting = new Set<string>()): SchemaModel | undefined {
  if (visiting.has(name)) return undefined;
  visiting.add(name);
  let result: SchemaModel = { name, fields: new Map(), strict: false, dependencies: new Set() };
  let cursor = expression;
  const operations: Array<{ kind: string; argument?: ts.Expression }> = [];
  while (ts.isCallExpression(cursor) && ts.isPropertyAccessExpression(cursor.expression)) {
    const kind = cursor.expression.name.text;
    if (kind === "object") break;
    operations.push({ kind, argument: cursor.arguments[0] });
    cursor = cursor.expression.expression;
  }
  if (ts.isCallExpression(cursor) && ts.isPropertyAccessExpression(cursor.expression) && cursor.expression.name.text === "object") {
    for (const [key, value] of propertyEntries(cursor.arguments[0], file, aliases)) result.fields.set(key, value);
  } else if (ts.isIdentifier(cursor)) {
    const dependency = cursor.text;
    result.dependencies.add(dependency);
    const source = declarationMap.get(dependency);
    const inherited = source ? modelExpression(dependency, source, declarationMap, file, aliases, new Set(visiting)) : undefined;
    if (inherited) {
      result = { name, fields: new Map(inherited.fields), strict: inherited.strict, dependencies: new Set([...inherited.dependencies, dependency]) };
    }
  }
  for (const operation of operations.reverse()) {
    if (operation.kind === "extend") {
      for (const [key, value] of propertyEntries(operation.argument, file, aliases)) result.fields.set(key, value);
    } else if (operation.kind === "merge" && operation.argument) {
      const merged = ts.isIdentifier(operation.argument)
        ? modelExpression(operation.argument.text, declarationMap.get(operation.argument.text) ?? operation.argument, declarationMap, file, aliases, new Set(visiting))
        : modelExpression(name, operation.argument, declarationMap, file, aliases, new Set(visiting));
      if (merged) {
        for (const [key, value] of merged.fields) result.fields.set(key, value);
        result.dependencies = new Set([...result.dependencies, ...merged.dependencies]);
      }
    } else if (operation.kind === "pick" && operation.argument && ts.isObjectLiteralExpression(operation.argument)) {
      const keys = new Set(operation.argument.properties.filter(ts.isPropertyAssignment).map((property) => property.name.getText(file).replace(/["']/g, "")));
      for (const key of [...result.fields.keys()]) if (!keys.has(key)) result.fields.delete(key);
    } else if (operation.kind === "omit" && operation.argument && ts.isObjectLiteralExpression(operation.argument)) {
      for (const property of operation.argument.properties.filter(ts.isPropertyAssignment)) result.fields.delete(property.name.getText(file).replace(/["']/g, ""));
    } else if (operation.kind === "partial") {
      for (const field of result.fields.values()) field.optional = true;
    } else if (operation.kind === "required") {
      for (const field of result.fields.values()) field.optional = false;
    } else if (operation.kind === "strict") {
      result.strict = true;
    }
  }
  visiting.delete(name);
  return result;
}

function schemaModels(fileName: string, source: string): Map<string, SchemaModel> {
  const file = sourceFile(fileName, source);
  const declarationMap = declarations(file);
  const aliases = zodAliases(file);
  const models = new Map<string, SchemaModel>();
  if (aliases.size === 0) return models;
  for (const [name, expression] of declarationMap) {
    const model = modelExpression(name, expression, declarationMap, file, aliases, new Set());
    if (model && model.fields.size > 0) models.set(name, model);
  }
  return models;
}

function toJsonProperty(field: FieldModel, forceNullable = false): Record<string, unknown> {
  const json: Record<string, unknown> = { type: (field.nullable || forceNullable) ? [field.type, "null"] : field.type };
  if (field.type === "string") {
    if (field.minLength !== undefined) json.minLength = field.minLength;
    if (field.maxLength !== undefined) json.maxLength = field.maxLength;
  } else {
    if (field.minimum !== undefined) json.minimum = field.minimum;
    if (field.maximum !== undefined) json.maximum = field.maximum;
  }
  if (field.enumValues) json.enum = field.enumValues;
  return json;
}

function toJsonSchema(model: SchemaModel, strictForProvider = false): Record<string, any> {
  const properties: Record<string, unknown> = {};
  const required: string[] = [];
  for (const field of model.fields.values()) {
    properties[field.name] = toJsonProperty(field, strictForProvider && field.optional);
    if (!field.optional || strictForProvider) required.push(field.name);
  }
  return { type: "object", properties, required, additionalProperties: strictForProvider ? false : !model.strict };
}

export function previewZodAsJsonSchema(fileName: string, source: string, schemaName?: string): { schemas: Array<{ name: string; schema: Record<string, unknown>; dependencies: string[] }> } {
  const models = schemaModels(fileName, source);
  return { schemas: [...models.values()].filter((model) => !schemaName || model.name === schemaName).map((model) => ({ name: model.name, schema: toJsonSchema(model), dependencies: [...model.dependencies] })) };
}

export interface ZodFuzzCase {
  schema: string;
  field: string;
  category: "boundary" | "null" | "undefined" | "shape";
  value: unknown;
}

export function fuzzZodSchemas(fileName: string, source: string, schemaName?: string): { cases: ZodFuzzCase[] } {
  const cases: ZodFuzzCase[] = [];
  for (const model of schemaModels(fileName, source).values()) {
    if (schemaName && model.name !== schemaName) continue;
    for (const field of model.fields.values()) {
      if (field.minimum !== undefined) {
        cases.push({ schema: model.name, field: field.name, category: "boundary", value: field.minimum - 1 });
        cases.push({ schema: model.name, field: field.name, category: "boundary", value: field.minimum });
      }
      if (field.maximum !== undefined) cases.push({ schema: model.name, field: field.name, category: "boundary", value: field.maximum + 1 });
      if (field.minLength !== undefined) cases.push({ schema: model.name, field: field.name, category: "boundary", value: "x".repeat(Math.max(0, field.minLength - 1)) });
      cases.push({ schema: model.name, field: field.name, category: "null", value: null });
      if (field.optional) cases.push({ schema: model.name, field: field.name, category: "undefined", value: undefined });
    }
  }
  return { cases };
}

export function compileZodForLlmProvider(fileName: string, source: string, schemaName: string, provider: LlmProvider): { provider: LlmProvider; schema: Record<string, any>; notes: string[] } {
  const model = schemaModels(fileName, source).get(schemaName);
  if (!model) return { provider, schema: {}, notes: [`Schema '${schemaName}' was not resolved.`] };
  const schema = toJsonSchema(model, true);
  const notes = ["All properties are required for strict Structured Outputs contracts; optional fields are represented as nullable when applicable."];
  if (provider === "gemini") {
    schema.propertyOrdering = [...model.fields.keys()];
    notes.push("Gemini propertyOrdering follows source declaration order.");
  }
  if (provider === "anthropic") notes.push("Anthropic JSON schema keywords should be validated by the receiving tool boundary.");
  return { provider, schema, notes };
}

export function sliceZodSchema(fileName: string, source: string, schemaName: string): { schema: string; dependencies: string[]; source: string[] } {
  const file = sourceFile(fileName, source);
  const declarationMap = declarations(file);
  const model = schemaModels(fileName, source).get(schemaName);
  const wanted = new Set([schemaName, ...(model?.dependencies ?? [])]);
  const snippets: string[] = [];
  for (const statement of file.statements) {
    if (!ts.isVariableStatement(statement)) continue;
    if (statement.declarationList.declarations.some((declaration) => ts.isIdentifier(declaration.name) && wanted.has(declaration.name.text))) snippets.push(statement.getText(file));
  }
  for (const dependency of model?.dependencies ?? []) if (!declarationMap.has(dependency)) snippets.push(`// unresolved: ${dependency}`);
  return { schema: schemaName, dependencies: [...(model?.dependencies ?? [])], source: snippets };
}

export function applyZodFixes(fileName: string, source: string): { source: string; appliedFixes: number; remaining: ReturnType<typeof scanZodSource> } {
  const unique = new Map<string, ZodTextEdit>();
  for (const diagnostic of scanZodSource(fileName, source)) {
    for (const fix of diagnostic.fixes) unique.set(`${fix.start}:${fix.end}:${fix.newText}`, fix);
  }
  const fixes = [...unique.values()].sort((left, right) => right.start - left.start || right.end - left.end);
  let healed = source;
  for (const fix of fixes) healed = `${healed.slice(0, fix.start)}${fix.newText}${healed.slice(fix.end)}`;
  return { source: healed, appliedFixes: fixes.length, remaining: scanZodSource(fileName, healed) };
}
