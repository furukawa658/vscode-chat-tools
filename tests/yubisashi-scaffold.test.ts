import { describe, expect, test } from "bun:test";
import { extractCSharpBoundaryPoints } from "../src/yubisashi/contracts";
import { extractBoundaryPoints } from "../src/yubisashi/extractor";
import { boundaryScaffold } from "../src/yubisashi/scaffold";

describe("Yubisashi scaffold", () => {
  test("Zod string length uses actual string inputs in Vitest", () => {
    const [point] = extractBoundaryPoints("schema.ts", "const value = z.string().max(3);");
    const scaffold = boundaryScaffold(point);
    expect(scaffold).toContain('["xx", true]');
    expect(scaffold).toContain('["xxxx", false]');
  });

  test("C# produces xUnit Theory and InlineData", () => {
    const [point] = extractCSharpBoundaryPoints("RuleFor(x => x.Amount).GreaterThanOrEqualTo(100);");
    const scaffold = boundaryScaffold(point);
    expect(scaffold).toContain("[Theory]");
    expect(scaffold).toContain("[InlineData(99, false)]");
    expect(scaffold).toContain("[InlineData(100, true)]");
  });
});
