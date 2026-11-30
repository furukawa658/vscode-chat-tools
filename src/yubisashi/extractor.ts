import ts from "typescript";

export type BoundaryValueKind = "number" | "string" | "array";

export interface BoundaryCandidate {
  value: string;
  literal: string;
  valid: boolean;
  reason: string;
  kind: BoundaryValueKind;
}

export interface BoundaryPoint {
  start: number;
  end: number;
  line: number;
  character: number;
  subject: string;
  expression: string;
  source: "comparison" | "zod" | "csharp";
  kind: BoundaryValueKind;
  candidates: BoundaryCandidate[];
}

const comparisonOperators = new Map<ts.SyntaxKind, string>([
  [ts.SyntaxKind.LessThanToken, "<"],
  [ts.SyntaxKind.LessThanEqualsToken, "<="],
  [ts.SyntaxKind.GreaterThanToken, ">"],
  [ts.SyntaxKind.GreaterThanEqualsToken, ">="],
  [ts.SyntaxKind.EqualsEqualsToken, "=="],
  [ts.SyntaxKind.EqualsEqualsEqualsToken, "==="],
  [ts.SyntaxKind.ExclamationEqualsToken, "!="],
  [ts.SyntaxKind.ExclamationEqualsEqualsToken, "!=="],
]);

const reverseOperator = new Map<string, string>([
  ["<", ">"],
  ["<=", ">="],
  [">", "<"],
  [">=", "<="],
  ["==", "=="],
  ["===", "==="],
  ["!=", "!="],
  ["!==", "!=="],
]);

interface NumericLiteral {
  raw: string;
}

function numericLiteral(node: ts.Expression): NumericLiteral | undefined {
  if (ts.isNumericLiteral(node)) {
    return safeNumericLiteral(node.getText());
  }
  if (
    ts.isPrefixUnaryExpression(node) &&
    node.operator === ts.SyntaxKind.MinusToken &&
    ts.isNumericLiteral(node.operand)
  ) {
    return safeNumericLiteral(node.getText());
  }
  return undefined;
}

function safeNumericLiteral(raw: string): NumericLiteral | undefined {
  const numericValue = Number(raw.replaceAll("_", ""));
  if (!Number.isFinite(numericValue) || Math.abs(numericValue) > Number.MAX_SAFE_INTEGER) return undefined;
  return decimalParts(raw) ? { raw } : undefined;
}

function decimalParts(raw: string): { units: bigint; scale: number } | undefined {
  const normalized = raw.replaceAll("_", "");
  if (/^[+-]?0[xob]/i.test(normalized)) {
    try {
      return { units: BigInt(normalized), scale: 0 };
    } catch {
      return undefined;
    }
  }
  const match = normalized.match(/^([+-]?)(\d*)(?:\.(\d*))?(?:e([+-]?\d+))?$/i);
  if (!match) return undefined;
  const fraction = match[3] ?? "";
  const digits = `${match[2] || "0"}${fraction}`.replace(/^0+(?=\d)/, "");
  let scale = fraction.length - Number(match[4] ?? 0);
  let units = BigInt(digits || "0");
  if (scale < 0) {
    units *= 10n ** BigInt(-scale);
    scale = 0;
  }
  if (match[1] === "-") units = -units;
  return { units, scale };
}

function formatUnits(units: bigint, scale: number): string {
  if (scale === 0) return units.toString();
  const negative = units < 0n;
  const digits = (negative ? -units : units).toString().padStart(scale + 1, "0");
  const value = `${digits.slice(0, -scale)}.${digits.slice(-scale)}`;
  return negative ? `-${value}` : value;
}

function accepts(operator: string, relation: -1 | 0 | 1): boolean {
  switch (operator) {
    case "<": return relation < 0;
    case "<=": return relation <= 0;
    case ">": return relation > 0;
    case ">=": return relation >= 0;
    case "==":
    case "===": return relation === 0;
    case "!=":
    case "!==": return relation !== 0;
    default: return false;
  }
}

function numericCandidates(operator: string, literal: NumericLiteral, label: string): BoundaryCandidate[] {
  const parsed = decimalParts(literal.raw);
  if (!parsed) return [];
  const relations = [-1, 0, 1] as const;
  return relations.map((relation) => {
    const value = formatUnits(parsed.units + BigInt(relation), parsed.scale);
    return {
      value,
      literal: value,
      valid: accepts(operator, relation),
      reason: relation < 0 ? `${label}: below` : relation === 0 ? `${label}: exact` : `${label}: above`,
      kind: "number",
    };
  });
}

function binaryBoundary(node: ts.BinaryExpression, sourceFile: ts.SourceFile): BoundaryPoint | undefined {
  const syntaxOperator = comparisonOperators.get(node.operatorToken.kind);
  if (!syntaxOperator) return undefined;

  const leftLiteral = numericLiteral(node.left);
  const rightLiteral = numericLiteral(node.right);
  if (leftLiteral === undefined && rightLiteral === undefined) return undefined;
  if (leftLiteral !== undefined && rightLiteral !== undefined) return undefined;

  const literal = rightLiteral ?? leftLiteral!;
  const operator = rightLiteral ? syntaxOperator : reverseOperator.get(syntaxOperator)!;
  const subjectNode = rightLiteral ? node.left : node.right;
  const start = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile));
  const end = sourceFile.getLineAndCharacterOfPosition(node.end);
  return {
    start: node.getStart(sourceFile),
    end: node.end,
    line: start.line,
    character: start.character,
    subject: subjectNode.getText(sourceFile),
    expression: node.getText(sourceFile),
    source: "comparison",
    kind: "number",
    candidates: numericCandidates(operator, literal, "Boundary"),
  };
}

function zodKind(expression: ts.Expression, _sourceFile: ts.SourceFile, aliases: Set<string>): BoundaryValueKind | undefined {
  const visit = (cursor: ts.Expression): BoundaryValueKind | undefined => {
    if (!ts.isCallExpression(cursor) || !ts.isPropertyAccessExpression(cursor.expression)) return undefined;
    const receiver = cursor.expression.expression;
    if (ts.isIdentifier(receiver) && aliases.has(receiver.text)) {
      const method = cursor.expression.name.text;
      return method === "array" || method === "string" || method === "number" ? method : undefined;
    }
    return visit(receiver);
  };
  return visit(expression);
}

function zodLengthCandidates(operator: string, literal: NumericLiteral, kind: "string" | "array", label: string): BoundaryCandidate[] {
  return numericCandidates(operator, literal, label).map((candidate) => {
    const length = Math.max(0, Math.floor(Number(candidate.value)));
    const actual = kind === "string" ? "x".repeat(length) : Array.from({ length }, (_, index) => index + 1);
    const serialized = JSON.stringify(actual);
    return {
      ...candidate,
      value: kind === "string" ? `length ${length}` : `items ${length}`,
      literal: serialized,
      kind,
    };
  });
}

function zodBoundary(node: ts.CallExpression, sourceFile: ts.SourceFile, aliases: Set<string>): BoundaryPoint | undefined {
  if (!ts.isPropertyAccessExpression(node.expression)) return undefined;
  const kind = zodKind(node.expression.expression, sourceFile, aliases);
  if (!kind) return undefined;
  const method = node.expression.name.text;
  const firstArgument = node.arguments[0];
  const literal = firstArgument ? numericLiteral(firstArgument) : undefined;
  let operator: string | undefined;
  if (literal) {
    operator = ({
      min: ">=",
      gte: ">=",
      gt: ">",
      length: "===",
      max: "<=",
      lte: "<=",
      lt: "<",
    } as Record<string, string>)[method];
  } else {
    if (kind !== "number") return undefined;
    if (method === "positive") return specialZodBoundary(node, sourceFile, method, kind, [
      { value: "0", literal: "0", valid: false, reason: "positive: exact zero", kind },
      { value: "1", literal: "1", valid: true, reason: "positive: smallest positive sample", kind },
    ]);
    if (method === "nonnegative") return specialZodBoundary(node, sourceFile, method, kind, [
      { value: "-1", literal: "-1", valid: false, reason: "nonnegative: below zero", kind },
      { value: "0", literal: "0", valid: true, reason: "nonnegative: exact zero", kind },
      { value: "1", literal: "1", valid: true, reason: "nonnegative: above zero", kind },
    ]);
    if (method === "negative") return specialZodBoundary(node, sourceFile, method, kind, [
      { value: "-1", literal: "-1", valid: true, reason: "negative: smallest negative sample", kind },
      { value: "0", literal: "0", valid: false, reason: "negative: exact zero", kind },
    ]);
    if (method === "nonpositive") return specialZodBoundary(node, sourceFile, method, kind, [
      { value: "-1", literal: "-1", valid: true, reason: "nonpositive: below zero", kind },
      { value: "0", literal: "0", valid: true, reason: "nonpositive: exact zero", kind },
      { value: "1", literal: "1", valid: false, reason: "nonpositive: above zero", kind },
    ]);
  }
  if (!operator || !literal) return undefined;

  const start = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile));
  return {
    start: node.getStart(sourceFile),
    end: node.end,
    line: start.line,
    character: start.character,
    subject: node.expression.expression.getText(sourceFile),
    expression: node.getText(sourceFile),
    source: "zod",
    kind,
    candidates: kind === "number"
      ? numericCandidates(operator, literal, `Zod .${method}()`)
      : zodLengthCandidates(operator, literal, kind, `Zod .${method}()`),
  };
}

function specialZodBoundary(
  node: ts.CallExpression,
  sourceFile: ts.SourceFile,
  method: string,
  kind: BoundaryValueKind,
  candidates: BoundaryCandidate[],
): BoundaryPoint {
  const start = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile));
  return {
    start: node.getStart(sourceFile),
    end: node.end,
    line: start.line,
    character: start.character,
    subject: ts.isPropertyAccessExpression(node.expression) ? node.expression.expression.getText(sourceFile) : node.getText(sourceFile),
    expression: node.getText(sourceFile),
    source: "zod",
    kind,
    candidates,
  };
}

export function extractBoundaryPoints(fileName: string, text: string): BoundaryPoint[] {
  const scriptKind = fileName.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const sourceFile = ts.createSourceFile(fileName, text, ts.ScriptTarget.Latest, true, scriptKind);
  const aliases = new Set(["z", "zod"]);
  for (const statement of sourceFile.statements) {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier) || statement.moduleSpecifier.text !== "zod") continue;
    const clause = statement.importClause;
    if (clause?.name) aliases.add(clause.name.text);
    if (clause?.namedBindings && ts.isNamespaceImport(clause.namedBindings)) aliases.add(clause.namedBindings.name.text);
    if (clause?.namedBindings && ts.isNamedImports(clause.namedBindings)) for (const element of clause.namedBindings.elements) if (element.propertyName?.text === "z" || (!element.propertyName && element.name.text === "z")) aliases.add(element.name.text);
  }
  const points: BoundaryPoint[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isBinaryExpression(node)) {
      const boundary = binaryBoundary(node, sourceFile);
      if (boundary) points.push(boundary);
    }
    if (ts.isCallExpression(node)) {
      const boundary = zodBoundary(node, sourceFile, aliases);
      if (boundary) points.push(boundary);
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return points.sort((left, right) => left.start - right.start || left.end - right.end);
}

export function boundaryMarkdown(point: BoundaryPoint): string {
  const rows = point.candidates.map((candidate) =>
    `| \`${candidate.value}\` | ${candidate.valid ? "valid" : "invalid"} | ${candidate.reason.replaceAll("|", "\\|")} |`,
  );
  return [
    `**Yubisashi boundary:** \`${point.expression}\``,
    "",
    "| Candidate | Expected | Reason |",
    "| --- | --- | --- |",
    ...rows,
  ].join("\n");
}
