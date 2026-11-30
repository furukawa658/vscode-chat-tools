import ts from "typescript";
import { BoundaryCandidate, BoundaryPoint, BoundaryValueKind } from "./extractor";

export interface TestSource {
  fileName: string;
  text: string;
}

export interface CoverageResult {
  point: BoundaryPoint;
  covered: BoundaryCandidate[];
  uncovered: BoundaryCandidate[];
  complete: boolean;
}

function literalText(node: ts.Node, sourceFile: ts.SourceFile): string | undefined {
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return JSON.stringify(node.text);
  if (ts.isNumericLiteral(node)) return node.getText(sourceFile).replaceAll("_", "");
  if (ts.isPrefixUnaryExpression(node) && node.operator === ts.SyntaxKind.MinusToken && ts.isNumericLiteral(node.operand)) {
    return `-${node.operand.getText(sourceFile).replaceAll("_", "")}`;
  }
  if (ts.isArrayLiteralExpression(node)) {
    const values = node.elements.map((element) => literalText(element, sourceFile));
    if (values.some((value) => value === undefined)) return undefined;
    return `[${values.join(",")}]`;
  }
  return undefined;
}

function isTestCall(node: ts.CallExpression, sourceFile: ts.SourceFile): boolean {
  const callee = node.expression.getText(sourceFile);
  return callee === "it" || callee === "test" || callee === "it.each" || callee === "test.each";
}

export function extractTestLiterals(fileName: string, text: string): string[] {
  if (/\.cs$/i.test(fileName)) {
    const values = new Set<string>();
    for (const match of text.matchAll(/InlineData\s*\(([^)]*)\)/g)) {
      for (const value of match[1].split(",").map((item) => item.trim()).filter(Boolean)) values.add(value.replace(/m|M$/, "").replaceAll("\\\"", '"'));
    }
    for (const match of text.matchAll(/Assert\.(?:Equal|NotEqual)\s*\(\s*(-?\d+(?:\.\d+)?|"(?:[^"]|\\.)*")/g)) values.add(match[1]);
    return [...values];
  }
  const sourceFile = ts.createSourceFile(fileName, text, ts.ScriptTarget.Latest, true, fileName.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const values = new Set<string>();
  const visit = (node: ts.Node) => {
    if (ts.isCallExpression(node) && isTestCall(node, sourceFile)) {
      const collect = (child: ts.Node) => {
        const literal = literalText(child, sourceFile);
        if (literal !== undefined) values.add(literal);
        ts.forEachChild(child, collect);
      };
      for (const argument of node.arguments) collect(argument);
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return [...values];
}

function candidateKey(candidate: BoundaryCandidate): string {
  return `${candidate.kind}:${candidate.literal.replace(/\s+/g, "")}`;
}

export function classifyCoverage(point: BoundaryPoint, testTexts: Array<string | TestSource>): CoverageResult {
  const literals = testTexts.flatMap((item, index) => typeof item === "string"
    ? extractTestLiterals(`test-${index}.ts`, item)
    : extractTestLiterals(item.fileName, item.text));
  const existing = new Set(literals.map((literal) => `${point.kind}:${literal.replace(/\s+/g, "")}`));
  const covered = point.candidates.filter((candidate) => existing.has(candidateKey(candidate)));
  const uncovered = point.candidates.filter((candidate) => !existing.has(candidateKey(candidate)));
  return { point, covered, uncovered, complete: uncovered.length === 0 };
}

export function coverageLabel(result: CoverageResult): string {
  if (result.complete) return `Yubisashi: covered ${result.covered.length}/${result.point.candidates.length}`;
  if (result.covered.length === 0) return `Yubisashi: uncovered ${result.uncovered.length}/${result.point.candidates.length}`;
  return `Yubisashi: partial ${result.covered.length}/${result.point.candidates.length}`;
}
