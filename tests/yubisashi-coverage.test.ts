import { describe, expect, test } from "bun:test";
import { classifyCoverage, extractTestLiterals } from "../src/yubisashi/coverage";
import { extractBoundaryPoints } from "../src/yubisashi/extractor";

describe("Yubisashi coverage", () => {
  test("Vitestのit.eachから既存境界値を抽出する", () => {
    const literals = extractTestLiterals("order.test.ts", `
      it.each([ [9999, false], [10000, true] ])('validates', () => {});
    `);
    expect(literals).toContain("9999");
    expect(literals).toContain("10000");
    expect(literals).not.toContain("10001");
  });

  test("未検証候補だけを返す", () => {
    const [point] = extractBoundaryPoints("order.ts", "const ok = amount >= 10000;");
    const result = classifyCoverage(point, ["it.each([[9999, false], [10000, true]])('x', () => {});"]);
    expect(result.covered.map((candidate) => candidate.literal)).toEqual(["9999", "10000"]);
    expect(result.uncovered.map((candidate) => candidate.literal)).toEqual(["10001"]);
    expect(result.complete).toBe(false);
  });

  test("文字列長候補を実値で照合する", () => {
    const [point] = extractBoundaryPoints("schema.ts", "const schema = z.string().max(3);");
    const result = classifyCoverage(point, ["it.each([['xx'], ['xxx'], ['xxxx']])('x', () => {});"]);
    expect(result.complete).toBe(true);
  });

  test("xUnit InlineDataをC#境界へ照合する", () => {
    const [point] = extractBoundaryPoints("order.ts", "const ok = amount >= 10000;");
    const result = classifyCoverage(point, [{ fileName: "OrderTests.cs", text: "[InlineData(9999, false)]\n[InlineData(10000, true)]\npublic void Check(int value, bool valid) {}" }]);
    expect(result.uncovered.map((candidate) => candidate.literal)).toEqual(["10001"]);
  });

  test("テスト外のリテラルはカバレッジへ数えない", () => {
    const [point] = extractBoundaryPoints("order.ts", "const ok = amount >= 10000;");
    const result = classifyCoverage(point, ["const fixture = 10000; it('x', () => expect(true).toBe(true));"]);
    expect(result.covered).toEqual([]);
  });
});
