import { describe, expect, test } from "bun:test";
import { analyzePruning } from "../src/yubisashi/pruner";

describe("Yubisashi pruning diagnostics", () => {
  test("同じ入力を持つ重複テストを報告する", () => {
    const findings = analyzePruning("x.test.ts", `it('one', () => { const x = 5; expect(x).toBe(5); });\nit('two', () => { const x = 5; expect(x).toBe(5); });`);
    expect(findings.some((finding) => finding.kind === "duplicate-input" && finding.testName === "two")).toBe(true);
  });

  test("恒真アサーションを報告する", () => {
    const findings = analyzePruning("x.test.ts", `it('constant', () => expect(true).toBe(true));`);
    expect(findings[0]).toMatchObject({ kind: "tautology", testName: "constant" });
  });

  test("既知境界を含むテストは非境界増殖に分類しない", () => {
    const findings = analyzePruning("x.test.ts", `it('edge', () => expect(100).toBe(100));`, new Set(["100"]));
    expect(findings.some((finding) => finding.kind === "non-boundary-bloat")).toBe(false);
  });

  test("xUnitの重複InlineDataと恒真Assertを診断する", () => {
    const findings = analyzePruning("OrderTests.cs", `[Theory]\n[InlineData(5)]\npublic void One(int value) {}\n[Theory]\n[InlineData(5)]\npublic void Two(int value) {}\n[Fact]\npublic void Constant() { Assert.True(true); }`);
    expect(findings.some((finding) => finding.kind === "duplicate-input")).toBe(true);
    expect(findings.some((finding) => finding.kind === "tautology")).toBe(true);
  });
});
