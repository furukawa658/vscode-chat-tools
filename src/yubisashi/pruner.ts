import ts from "typescript";

export interface PruningFinding {
  kind: "duplicate-input" | "tautology" | "non-boundary-bloat";
  line: number;
  testName: string;
  reason: string;
  duplicateOf?: string;
}

function testTitle(node: ts.CallExpression, sourceFile: ts.SourceFile): string {
  const first = node.arguments[0];
  return first && (ts.isStringLiteral(first) || ts.isNoSubstitutionTemplateLiteral(first)) ? first.text : node.expression.getText(sourceFile);
}

function literalSignature(node: ts.Node, sourceFile: ts.SourceFile): string[] {
  const values: string[] = [];
  const visit = (child: ts.Node) => {
    if (ts.isNumericLiteral(child) || ts.isStringLiteral(child) || ts.isNoSubstitutionTemplateLiteral(child)) {
      values.push(child.getText(sourceFile));
    }
    ts.forEachChild(child, visit);
  };
  visit(node);
  return values;
}

export function analyzePruning(fileName: string, text: string, boundaries: Set<string> = new Set()): PruningFinding[] {
  if (/\.cs$/i.test(fileName)) {
    const findings: PruningFinding[] = [];
    const seen = new Map<string, string>();
    const methods = [...text.matchAll(/(?:\[(?:Fact|Theory)[^\]]*\]\s*)+(?:(?:\[InlineData\s*\(([^)]*)\)\]\s*)+)?public\s+(?:async\s+)?(?:void|Task)\s+(\w+)\s*\(/g)];
    for (const match of methods) {
      const line = text.slice(0, match.index ?? 0).split(/\r?\n/).length;
      const signature = match[1]?.replace(/\s+/g, "") ?? "";
      const title = match[2];
      if (signature && seen.has(signature)) findings.push({ kind: "duplicate-input", line, testName: title, reason: `Same InlineData signature as '${seen.get(signature)}'.`, duplicateOf: seen.get(signature) });
      else if (signature) seen.set(signature, title);
    }
    for (const match of text.matchAll(/Assert\.True\s*\(\s*true\s*\)|Assert\.False\s*\(\s*false\s*\)/g)) {
      findings.push({ kind: "tautology", line: text.slice(0, match.index ?? 0).split(/\r?\n/).length, testName: "xUnit assertion", reason: "The assertion compares a constant with its own expectation." });
    }
    return findings;
  }
  const sourceFile = ts.createSourceFile(fileName, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const findings: PruningFinding[] = [];
  const seen = new Map<string, { title: string }>();
  const visit = (node: ts.Node) => {
    if (ts.isCallExpression(node)) {
      const callee = node.expression.getText(sourceFile);
      if (callee === "it" || callee === "test") {
        const title = testTitle(node, sourceFile);
        const line = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile)).line + 1;
        const block = node.getText(sourceFile);
        const literals = node.arguments.slice(1).flatMap((argument) => literalSignature(argument, sourceFile));
        const signature = [...new Set(literals)].sort().join("|");
        const duplicate = signature ? seen.get(signature) : undefined;
        if (duplicate) {
          findings.push({ kind: "duplicate-input", line, testName: title, reason: `Same literal input signature as '${duplicate.title}'.`, duplicateOf: duplicate.title });
        } else if (signature) {
          seen.set(signature, { title });
        }
        if (/expect\(\s*(true|false)\s*\)\.toBe\(\s*(true|false)\s*\)/.test(block)) {
          findings.push({ kind: "tautology", line, testName: title, reason: "The assertion compares a constant with another constant." });
        } else if (boundaries.size > 0 && literals.length > 0 && !literals.some((literal) => boundaries.has(literal.replaceAll("'", '"')))) {
          findings.push({ kind: "non-boundary-bloat", line, testName: title, reason: "The test contains literals but none of the known boundary values." });
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return findings;
}
