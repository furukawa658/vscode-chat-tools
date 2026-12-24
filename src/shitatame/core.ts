import { createHash } from "node:crypto";
import { isAbsolute, relative, resolve, sep } from "node:path";
import type {
  BusinessRule,
  DriftItem,
  ExtractedSpec,
  ExtractedUnit,
  FieldDiff,
  RuleDiff,
  SpecCategory,
  SpecField,
  SpecIrDocument,
  SpecUnit,
} from "./types";

const supportedValueTypes = new Set(["int", "long", "short", "byte", "decimal", "double", "float", "bool", "DateTime", "DateOnly", "Guid"]);

function normalizePath(filePath: string): string {
  return filePath.replaceAll("\\", "/");
}

export function resolveWorkspaceOutputPath(workspacePath: string, configuredPath: string): string {
  const workspace = resolve(workspacePath);
  const target = resolve(workspace, configuredPath);
  const difference = relative(workspace, target);
  if (isAbsolute(configuredPath) || difference === ".." || difference.startsWith(`..${sep}`) || isAbsolute(difference)) {
    throw new Error("CodeSpec Sync output directory must stay inside the workspace folder");
  }
  return target;
}

function normalizeUnknown(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(normalizeUnknown);
  if (value && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, child]) => child !== undefined)
      .sort(([left], [right]) => left.localeCompare(right));
    return Object.fromEntries(entries.map(([key, child]) => [key, normalizeUnknown(child)]));
  }
  return value;
}

export function computeSpecHash(spec: ExtractedSpec): string {
  return createHash("sha256").update(JSON.stringify(normalizeUnknown(spec))).digest("hex").slice(0, 16);
}

function extractBalanced(code: string, openIndex: number, open = "{", close = "}"): string | undefined {
  let depth = 0;
  let quote: "'" | '"' | "`" | undefined;
  let escaped = false;
  for (let index = openIndex; index < code.length; index += 1) {
    const char = code[index];
    if (quote) {
      if (escaped) escaped = false;
      else if (char === "\\") escaped = true;
      else if (char === quote) quote = undefined;
      continue;
    }
    if (char === '"' || char === "'" || char === "`") {
      quote = char;
      continue;
    }
    if (char === open) depth += 1;
    if (char === close) {
      depth -= 1;
      if (depth === 0) return code.slice(openIndex + 1, index);
    }
  }
  return undefined;
}

function extractCSharpSummary(code: string, start: number): string | undefined {
  const prefix = code.slice(0, start).split(/\r?\n/).slice(-6);
  const summaries: string[] = [];
  for (const line of prefix.reverse()) {
    const match = line.match(/^\s*\/\/\/\s*(.*)$/);
    if (!match) break;
    const text = match[1].replace(/<\/?summary>/g, "").trim();
    if (text) summaries.unshift(text);
  }
  return summaries.join(" ") || undefined;
}

function fluentValidationRules(code: string, typeName: string, fields: SpecField[]): BusinessRule[] {
  if (!code.includes(`AbstractValidator<${typeName}>`)) return [];
  const rules: BusinessRule[] = [];
  const rulePattern = /RuleFor\(\s*\w+\s*=>\s*\w+\.(\w+)\s*\)\s*([^;]+);/g;
  let match: RegExpExecArray | null;
  let index = 1;
  while ((match = rulePattern.exec(code))) {
    const propertyName = match[1];
    const chain = match[2];
    const field = fields.find((item) => item.physicalName === propertyName);
    if (field && (/\.NotEmpty\(\)/.test(chain) || /\.NotNull\(\)/.test(chain))) field.required = true;
    const max = chain.match(/\.MaximumLength\(\s*(\d+)\s*\)/);
    const min = chain.match(/\.MinimumLength\(\s*(\d+)\s*\)/);
    if (field && max) field.maxLength = Number(max[1]);
    if (field && min) field.minLength = Number(min[1]);
    if (/\.Must\(/.test(chain) || /\.When\(/.test(chain)) {
      rules.push({
        id: `BR-${typeName}-${String(index).padStart(3, "0")}`,
        condition: `${propertyName}${chain.trim()}`,
        description: `${propertyName} に対するカスタム業務バリデーション`,
      });
      index += 1;
    }
  }
  return rules;
}

function extractCSharp(filePath: string, code: string): ExtractedUnit[] {
  const units: ExtractedUnit[] = [];
  const typePattern = /\b(?:public\s+|internal\s+)?(?:sealed\s+)?(?:class|record)\s+(\w+)\b[^\{;]*\{/g;
  let typeMatch: RegExpExecArray | null;
  while ((typeMatch = typePattern.exec(code))) {
    const typeName = typeMatch[1];
    if (!/(Dto|Request|Response|ViewModel|Entity)$/.test(typeName)) continue;
    const body = extractBalanced(code, code.indexOf("{", typeMatch.index));
    if (body === undefined) continue;
    const fields: SpecField[] = [];
    const propertyPattern = /(?:\[[^\]]*\]\s*)*public\s+(?:required\s+)?([A-Za-z_][\w<>,\[\].? ]*?)\s+(\w+)\s*\{[^}]*\}/g;
    let propertyMatch: RegExpExecArray | null;
    while ((propertyMatch = propertyPattern.exec(body))) {
      const declaration = propertyMatch[0];
      const rawType = propertyMatch[1].trim();
      const propertyName = propertyMatch[2];
      const nullable = rawType.endsWith("?");
      const dataType = rawType.replace(/\?$/, "").trim();
      const attributes = declaration.match(/\[[^\]]*\]/g)?.join(" ") ?? "";
      const maxLength = attributes.match(/(?:MaxLength|StringLength)\(\s*(\d+)/);
      const range = attributes.match(/Range\(\s*([^,]+)\s*,\s*([^)]+)\s*\)/);
      const pattern = attributes.match(/RegularExpression\(\s*"([^"]+)"/);
      fields.push({
        physicalName: propertyName,
        logicalName: extractCSharpSummary(body, propertyMatch.index),
        dataType,
        required: /\brequired\s+/.test(declaration) || /\[Required\b/.test(attributes) || (!nullable && supportedValueTypes.has(dataType)),
        maxLength: maxLength ? Number(maxLength[1]) : undefined,
        rangeMin: range?.[1].trim(),
        rangeMax: range?.[2].trim(),
        pattern: pattern?.[1],
      });
    }
    const category: SpecCategory = typeName.endsWith("Entity") ? "entity" : "screen";
    const extracted: ExtractedSpec = { fields, rules: fluentValidationRules(code, typeName, fields) };
    units.push({
      unitId: `${category.toUpperCase()}-${typeName}`,
      category,
      title: extractCSharpSummary(code, typeMatch.index) ?? typeName,
      sourceFiles: [normalizePath(filePath)],
      extracted,
      hash: computeSpecHash(extracted),
    });
  }

  const endpointPattern = /\.Map(Get|Post|Put|Delete|Patch)\s*\(\s*["`]([^"`]+)["`]([\s\S]*?)\)\s*;/g;
  let endpointMatch: RegExpExecArray | null;
  while ((endpointMatch = endpointPattern.exec(code))) {
    const method = endpointMatch[1].toUpperCase();
    const path = endpointMatch[2];
    const body = endpointMatch[3];
    const responses: Array<{ status: number; description: string }> = [];
    if (/Results\.Ok|TypedResults\.Ok/.test(body)) responses.push({ status: 200, description: "OK" });
    if (/Results\.Created|TypedResults\.Created/.test(body)) responses.push({ status: 201, description: "Created" });
    if (/BadRequest|ValidationProblem/.test(body)) responses.push({ status: 400, description: "Bad Request" });
    if (/NotFound/.test(body)) responses.push({ status: 404, description: "Not Found" });
    if (/Unauthorized/.test(body)) responses.push({ status: 401, description: "Unauthorized" });
    if (responses.length === 0) responses.push({ status: 200, description: "Response" });
    const extracted: ExtractedSpec = {
      endpoint: { method, path, responses },
      fields: [],
      rules: [],
    };
    units.push({
      unitId: `API-${method}-${path.replace(/[^a-zA-Z0-9]+/g, "_").replace(/^_|_$/g, "")}`,
      category: "api",
      title: `${method} ${path}`,
      sourceFiles: [normalizePath(filePath)],
      extracted,
      hash: computeSpecHash(extracted),
    });
  }
  return units;
}

function extractTypeScript(filePath: string, code: string): ExtractedUnit[] {
  const units: ExtractedUnit[] = [];
  const schemaPattern = /\b(?:const|let)\s+(\w+)\s*=\s*z\.object\s*\(/g;
  let schemaMatch: RegExpExecArray | null;
  while ((schemaMatch = schemaPattern.exec(code))) {
    const openIndex = code.indexOf("{", schemaMatch.index);
    const body = extractBalanced(code, openIndex, "{", "}");
    if (body === undefined) continue;
    const fields: SpecField[] = [];
    const propertyPattern = /(?:["'])?(\w+)(?:["'])?\s*:\s*((?:z\.)[^,}\n]+(?:\([^)]*\)[^,}\n]*)?)/g;
    let propertyMatch: RegExpExecArray | null;
    while ((propertyMatch = propertyPattern.exec(body))) {
      const name = propertyMatch[1];
      const chain = propertyMatch[2];
      const dataType = /z\.number/.test(chain) ? "number" : /z\.boolean/.test(chain) ? "boolean" : /z\.date/.test(chain) ? "date" : "string";
      const min = chain.match(/\.min\(\s*(\d+)/);
      const max = chain.match(/\.max\(\s*(\d+)/);
      const regex = chain.match(/\.regex\(\s*\/([^/]+)\//);
      fields.push({
        physicalName: name,
        dataType,
        required: !/\.optional\(\)/.test(chain) && !/\.nullable\(\)/.test(chain),
        minLength: dataType === "string" && min ? Number(min[1]) : undefined,
        maxLength: dataType === "string" && max ? Number(max[1]) : undefined,
        rangeMin: dataType === "number" && min ? min[1] : undefined,
        rangeMax: dataType === "number" && max ? max[1] : undefined,
        pattern: regex?.[1],
      });
    }
    if (fields.length === 0) continue;
    const extracted: ExtractedSpec = { fields, rules: [] };
    units.push({
      unitId: `SCREEN-${schemaMatch[1]}`,
      category: "screen",
      title: schemaMatch[1],
      sourceFiles: [normalizePath(filePath)],
      extracted,
      hash: computeSpecHash(extracted),
    });
  }
  return units;
}

function extractSql(filePath: string, code: string): ExtractedUnit[] {
  const units: ExtractedUnit[] = [];
  const tablePattern = /CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?(?:[\w]+\.)?\[?([\w]+)\]?\s*\(([\s\S]*?)\)\s*;/gi;
  let tableMatch: RegExpExecArray | null;
  while ((tableMatch = tablePattern.exec(code))) {
    const fields: SpecField[] = [];
    for (const rawLine of tableMatch[2].split(/,\s*(?=\r?\n|\[|\w)/)) {
      const line = rawLine.trim();
      if (!line || /^(PRIMARY|FOREIGN|CONSTRAINT|UNIQUE|INDEX|CHECK)\b/i.test(line)) continue;
      const column = line.match(/^\[?(\w+)\]?\s+([A-Z0-9_]+(?:\(\s*\d+(?:\s*,\s*\d+)?\s*\))?)(.*)$/i);
      if (!column) continue;
      const length = column[2].match(/\(\s*(\d+)/);
      fields.push({
        physicalName: column[1],
        dataType: column[2].replaceAll(/\s+/g, "").toUpperCase(),
        required: /\bNOT\s+NULL\b/i.test(column[3]),
        maxLength: length ? Number(length[1]) : undefined,
      });
    }
    const extracted: ExtractedSpec = { fields, rules: [] };
    units.push({
      unitId: `TBL-${tableMatch[1]}`,
      category: "entity",
      title: `Table: ${tableMatch[1]}`,
      sourceFiles: [normalizePath(filePath)],
      extracted,
      hash: computeSpecHash(extracted),
    });
  }
  return units;
}

export function extractFile(filePath: string, code: string): ExtractedUnit[] {
  const normalized = normalizePath(filePath);
  if (/\.cs$/i.test(normalized)) return extractCSharp(normalized, code);
  if (/\.tsx?$/i.test(normalized)) return extractTypeScript(normalized, code);
  if (/\.sql$/i.test(normalized)) return extractSql(normalized, code);
  return [];
}

function compareFields(before: SpecField[], after: SpecField[]): FieldDiff[] {
  const diffs: FieldDiff[] = [];
  const beforeMap = new Map(before.map((field) => [field.physicalName, field]));
  const afterMap = new Map(after.map((field) => [field.physicalName, field]));
  for (const [name, current] of afterMap) {
    const previous = beforeMap.get(name);
    if (!previous) {
      diffs.push({ type: "added", physicalName: name, details: `Added ${current.dataType}${current.required ? " (required)" : ""}` });
      continue;
    }
    const changes: string[] = [];
    if (previous.dataType !== current.dataType) changes.push(`type: ${previous.dataType} -> ${current.dataType}`);
    if (previous.required !== current.required) changes.push(`required: ${previous.required} -> ${current.required}`);
    for (const key of ["minLength", "maxLength", "rangeMin", "rangeMax", "pattern"] as const) {
      if (previous[key] !== current[key]) changes.push(`${key}: ${previous[key] ?? "-"} -> ${current[key] ?? "-"}`);
    }
    if (changes.length > 0) diffs.push({ type: "modified", physicalName: name, details: changes.join(", ") });
  }
  for (const name of beforeMap.keys()) {
    if (!afterMap.has(name)) diffs.push({ type: "removed", physicalName: name, details: "Removed" });
  }
  return diffs;
}

function compareRules(before: BusinessRule[], after: BusinessRule[]): RuleDiff[] {
  const diffs: RuleDiff[] = [];
  const beforeMap = new Map(before.map((rule) => [rule.id, rule]));
  const afterMap = new Map(after.map((rule) => [rule.id, rule]));
  for (const [id, current] of afterMap) {
    const previous = beforeMap.get(id);
    if (!previous) diffs.push({ type: "added", ruleId: id, details: "Added" });
    else if (JSON.stringify(previous) !== JSON.stringify(current)) diffs.push({ type: "modified", ruleId: id, details: "Condition or description changed" });
  }
  for (const id of beforeMap.keys()) if (!afterMap.has(id)) diffs.push({ type: "removed", ruleId: id, details: "Removed" });
  return diffs;
}

function unitFromBaseline(unit: SpecUnit): ExtractedUnit {
  return {
    unitId: unit.unitId,
    category: unit.category,
    title: unit.title,
    sourceFiles: unit.sourceFiles,
    extracted: unit.extracted,
    hash: unit.specHash,
  };
}

export function detectDrift(
  baseline: SpecIrDocument,
  currentUnits: ExtractedUnit[],
  options: { fullScan: boolean; touchedFiles?: string[] },
): DriftItem[] {
  const drifts: DriftItem[] = [];
  const currentMap = new Map(currentUnits.map((unit) => [unit.unitId, unit]));
  for (const current of currentUnits) {
    const previous = baseline.units[current.unitId];
    if (!previous) {
      drifts.push({
        unitId: current.unitId,
        title: current.title,
        category: current.category,
        sourceFiles: current.sourceFiles,
        driftType: "new_unit",
        fieldDiffs: current.extracted.fields.map((field) => ({ type: "added", physicalName: field.physicalName, details: `Added ${field.dataType}` })),
        ruleDiffs: current.extracted.rules.map((rule) => ({ type: "added", ruleId: rule.id, details: "Added" })),
        latestExtracted: current.extracted,
        latestHash: current.hash,
      });
    } else if (previous.specHash !== current.hash) {
      const endpointChanged = JSON.stringify(previous.extracted.endpoint) !== JSON.stringify(current.extracted.endpoint);
      drifts.push({
        unitId: current.unitId,
        title: current.title,
        category: current.category,
        sourceFiles: current.sourceFiles,
        driftType: "spec_changed",
        fieldDiffs: compareFields(previous.extracted.fields, current.extracted.fields),
        ruleDiffs: compareRules(previous.extracted.rules, current.extracted.rules),
        endpointDiff: endpointChanged ? { details: "Endpoint or response contract changed" } : undefined,
        latestExtracted: current.extracted,
        latestHash: current.hash,
      });
    }
  }

  const touched = new Set((options.touchedFiles ?? []).map(normalizePath));
  for (const previous of Object.values(baseline.units)) {
    if (currentMap.has(previous.unitId)) continue;
    const shouldReport = options.fullScan || previous.sourceFiles.some((file) => touched.has(normalizePath(file)));
    if (!shouldReport) continue;
    drifts.push({
      unitId: previous.unitId,
      title: previous.title,
      category: previous.category,
      sourceFiles: previous.sourceFiles,
      driftType: "deleted_unit",
      fieldDiffs: [],
      ruleDiffs: [],
    });
  }
  return drifts;
}

export function mergeDrift(baseline: SpecIrDocument, drift: DriftItem, timestamp = new Date().toISOString()): SpecIrDocument {
  const units = { ...baseline.units };
  if (drift.driftType === "deleted_unit") {
    delete units[drift.unitId];
  } else if (drift.latestExtracted && drift.latestHash) {
    const old = units[drift.unitId];
    const mergedFields = drift.latestExtracted.fields.map((field) => {
      const previousField = old?.extracted.fields.find((item) => item.physicalName === field.physicalName);
      return { ...field, logicalName: field.logicalName ?? previousField?.logicalName };
    });
    units[drift.unitId] = {
      unitId: drift.unitId,
      category: drift.category,
      title: old?.title ?? drift.title,
      sourceFiles: drift.sourceFiles,
      specHash: drift.latestHash,
      lastSyncedAt: timestamp,
      extracted: { ...drift.latestExtracted, fields: mergedFields },
      narrative: old?.narrative ?? { businessPurpose: "", operationalNotes: "" },
    };
  }
  return { ...baseline, units, updatedAt: timestamp };
}

export function mergeObservedDrifts(existing: DriftItem[], observed: DriftItem[], affectedFiles: string[]): DriftItem[] {
  const touched = new Set(affectedFiles.map(normalizePath));
  const observedIds = new Set(observed.map((drift) => drift.unitId));
  const retained = existing.filter((drift) =>
    !observedIds.has(drift.unitId) && !drift.sourceFiles.some((file) => touched.has(normalizePath(file))),
  );
  return [...retained, ...observed];
}

export function driftSummary(drift: DriftItem): string {
  if (drift.driftType === "new_unit") return `New specification: ${drift.title}`;
  if (drift.driftType === "deleted_unit") return `Removed specification: ${drift.title}`;
  const details = [
    ...drift.fieldDiffs.map((item) => item.physicalName),
    ...drift.ruleDiffs.map((item) => item.ruleId),
    ...(drift.endpointDiff ? ["endpoint"] : []),
  ];
  return `${drift.title}: ${details.slice(0, 4).join(", ") || "specification changed"}`;
}

export function renderDriftReport(drifts: DriftItem[]): string {
  const labels: Record<DriftItem["driftType"], string> = {
    new_unit: "New spec",
    deleted_unit: "Removed spec",
    spec_changed: "Spec changed",
  };
  if (drifts.length === 0) {
    return [
      "## CodeSpec Sync: Design Drift",
      "",
      "No design drift detected.",
      "",
      "Generated by [CodeSpec Sync](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.shitatame).",
      "",
    ].join("\n");
  }
  const detailLines = drifts.flatMap((drift) => [
    `### ${drift.title} (\`${drift.unitId}\`)`,
    "",
    ...drift.fieldDiffs.map((item) => `- \`${item.physicalName}\`: ${item.details}`),
    ...drift.ruleDiffs.map((item) => `- Rule \`${item.ruleId}\`: ${item.details}`),
    ...(drift.endpointDiff ? [`- Endpoint: ${drift.endpointDiff.details}`] : []),
    "",
  ]);
  return [
    "## CodeSpec Sync: Design Drift",
    "",
    `Detected ${drifts.length} design drift${drifts.length === 1 ? "" : "s"}.`,
    "",
    "| Change | Unit | Title | Source |",
    "| --- | --- | --- | --- |",
    ...drifts.map((drift) => `| ${labels[drift.driftType]} | \`${drift.unitId}\` | ${escapeCell(drift.title)} | ${drift.sourceFiles.map((file) => `\`${escapeCell(file)}\``).join("<br>")} |`),
    "",
    ...detailLines,
    "Generated by [CodeSpec Sync](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.shitatame).",
    "",
  ].join("\n");
}

export function emptyDocument(projectName: string): SpecIrDocument {
  return {
    schemaVersion: "1.0.0",
    projectName,
    updatedAt: new Date(0).toISOString(),
    units: {},
    revisionHistory: [],
  };
}

export function baselineUnits(document: SpecIrDocument): ExtractedUnit[] {
  return Object.values(document.units).map(unitFromBaseline);
}

function escapeCell(value: string): string {
  return value.replaceAll("|", "\\|").replaceAll("\n", " ");
}

function mermaidIdentifier(value: string): string {
  const clean = value.replace(/[^A-Za-z0-9_]/g, "_") || "item";
  const prefix = /^[A-Za-z_]/.test(clean) ? clean : `item_${clean}`;
  return prefix === value ? prefix : `${prefix}_${createHash("sha256").update(value).digest("hex").slice(0, 6)}`;
}

function mermaidLabel(value: string): string {
  return value.replaceAll("\"", "'").replaceAll("\n", " ");
}

export function narrativeFromMarkdown(markdown: string, fallback: SpecUnit["narrative"]): SpecUnit["narrative"] {
  const readBlock = (name: string) => {
    const start = `<!-- shitatame:${name}:start -->`;
    const end = `<!-- shitatame:${name}:end -->`;
    const hasStart = markdown.includes(start);
    const hasEnd = markdown.includes(end);
    if (hasStart !== hasEnd) throw new Error(`Malformed CodeSpec Sync marker pair for ${name}`);
    if (!hasStart) return undefined;
    return markdown.slice(markdown.indexOf(start) + start.length, markdown.indexOf(end)).trim();
  };
  return {
    businessPurpose: readBlock("purpose") ?? fallback.businessPurpose,
    operationalNotes: readBlock("notes") ?? fallback.operationalNotes,
  };
}

export function renderUnitMarkdown(unit: SpecUnit, revisionHistory: SpecIrDocument["revisionHistory"]): string {
  const lines = [
    `# Basic Design: ${unit.title} (${unit.unitId})`,
    "",
    `- Category: ${unit.category}`,
    `- Last synchronized: ${unit.lastSyncedAt}`,
    `- Sources: ${unit.sourceFiles.map((file) => `\`${file}\``).join(", ")}`,
    "",
    "## Business purpose",
    "<!-- shitatame:purpose:start -->",
    unit.narrative.businessPurpose,
    "<!-- shitatame:purpose:end -->",
    "",
  ];
  if (unit.extracted.endpoint) {
    lines.push(
      "## API contract",
      "",
      `- Method and path: \`${unit.extracted.endpoint.method} ${unit.extracted.endpoint.path}\``,
      ...(unit.extracted.endpoint.requestTypes?.length ? [`- Request types: ${unit.extracted.endpoint.requestTypes.map((item) => `\`${item}\``).join(", ")}`] : []),
      ...(unit.extracted.endpoint.responseTypes?.length ? [`- Response types: ${unit.extracted.endpoint.responseTypes.map((item) => `\`${item}\``).join(", ")}`] : []),
      "",
      "| Status | Description |",
      "| --- | --- |",
      ...unit.extracted.endpoint.responses.map((response) => `| ${response.status} | ${escapeCell(response.description)} |`),
      "",
    );
  }
  if (unit.extracted.fields.length > 0) {
    lines.push(
      "## Fields",
      "<!-- shitatame:fields:start -->",
      "| Physical name | Logical name | Type | Required | Constraints |",
      "| --- | --- | --- | --- | --- |",
    );
    for (const field of unit.extracted.fields) {
      const constraints: string[] = [];
      if (field.minLength !== undefined) constraints.push(`minLength=${field.minLength}`);
      if (field.maxLength !== undefined) constraints.push(`maxLength=${field.maxLength}`);
      if (field.rangeMin !== undefined || field.rangeMax !== undefined) constraints.push(`range=${field.rangeMin ?? "-"}..${field.rangeMax ?? "-"}`);
      if (field.pattern) constraints.push(`pattern=${field.pattern}`);
      lines.push(`| \`${escapeCell(field.physicalName)}\` | ${escapeCell(field.logicalName ?? "")} | \`${escapeCell(field.dataType)}\` | ${field.required ? "Yes" : "No"} | ${escapeCell(constraints.join(", "))} |`);
    }
    lines.push("<!-- shitatame:fields:end -->", "");
  }
  if (unit.category === "entity" && unit.extracted.fields.length > 0) {
    const entity = mermaidIdentifier(unit.unitId.replace(/^(ENTITY|TBL)-/, ""));
    lines.push(
      "## Entity diagram",
      "```mermaid",
      "erDiagram",
      `  ${entity} {`,
      ...unit.extracted.fields.map((field) => `    ${mermaidIdentifier(field.dataType)} ${mermaidIdentifier(field.physicalName)}${field.required ? ' "required"' : ""}`),
      "  }",
      "```",
      "",
    );
  }
  if (unit.extracted.stateTransitions?.length) {
    lines.push(
      "## State transitions",
      "| From | To | Trigger |",
      "| --- | --- | --- |",
      ...unit.extracted.stateTransitions.map((transition) => `| ${escapeCell(transition.from)} | ${escapeCell(transition.to)} | ${escapeCell(transition.trigger)} |`),
      "",
      "```mermaid",
      "stateDiagram-v2",
      ...unit.extracted.stateTransitions.map((transition) => `  ${mermaidIdentifier(transition.from)} --> ${mermaidIdentifier(transition.to)}: ${mermaidLabel(transition.trigger)}`),
      "```",
      "",
    );
  }
  if (unit.extracted.rules.length > 0) {
    lines.push("## Business rules", "| Rule ID | Description | Condition |", "| --- | --- | --- |");
    for (const rule of unit.extracted.rules) lines.push(`| ${escapeCell(rule.id)} | ${escapeCell(rule.description)} | \`${escapeCell(rule.condition)}\` |`);
    lines.push("");
  }
  lines.push(
    "## Operational notes",
    "<!-- shitatame:notes:start -->",
    unit.narrative.operationalNotes,
    "<!-- shitatame:notes:end -->",
    "",
    "## Revision history",
    "| Date | Change |",
    "| --- | --- |",
    ...revisionHistory.slice(0, 20).map((entry) => `| ${entry.date} | ${escapeCell(entry.summary)} |`),
    "",
  );
  return lines.join("\n");
}

export function renderIndexMarkdown(document: SpecIrDocument): string {
  const units = Object.values(document.units).sort((left, right) => left.unitId.localeCompare(right.unitId));
  return [
    `# Basic Design Index: ${document.projectName}`,
    "",
    `Updated: ${document.updatedAt}`,
    "",
    "| ID | Category | Title | Last synchronized |",
    "| --- | --- | --- | --- |",
    ...units.map((unit) => `| [${unit.unitId}](./${unit.unitId}.md) | ${unit.category} | ${escapeCell(unit.title)} | ${unit.lastSyncedAt.slice(0, 10)} |`),
    "",
  ].join("\n");
}
