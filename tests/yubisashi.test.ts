import { describe, expect, test } from "bun:test";
import { boundaryMarkdown, extractBoundaryPoints } from "../src/yubisashi/extractor";
import { mapWithConcurrency } from "../src/yubisashi/concurrency";

function points(source: string) {
  return extractBoundaryPoints("sample.ts", source);
}

describe("Yubisashi boundary extraction", () => {
  test("比較演算子からN-1・N・N+1と期待結果を作る", () => {
    const [point] = points("const allowed = amount >= 10000;");
    expect(point.subject).toBe("amount");
    expect(point.expression).toBe("amount >= 10000");
    expect(point.candidates.map((candidate) => candidate.value)).toEqual(["9999", "10000", "10001"]);
    expect(point.candidates.map((candidate) => candidate.valid)).toEqual([false, true, true]);
  });

  test("数値が左辺なら比較演算子を反転する", () => {
    const [point] = points("const allowed = 10 < amount;");
    expect(point.subject).toBe("amount");
    expect(point.candidates.map((candidate) => candidate.valid)).toEqual([false, false, true]);
  });

  test("小数境界は表現桁に合わせて隣接値を作る", () => {
    const [point] = points("const allowed = ratio <= 0.05;");
    expect(point.candidates.map((candidate) => candidate.value)).toEqual(["0.04", "0.05", "0.06"]);
    expect(point.candidates.map((candidate) => candidate.valid)).toEqual([true, true, false]);
  });

  test("指数表記でも同じ有効桁の隣接値を作る", () => {
    const integerPoint = points("const allowed = count > 1e2;")[0];
    const decimalPoint = points("const allowed = ratio >= 1.2e-3;")[0];
    expect(integerPoint.candidates.map((candidate) => candidate.value)).toEqual(["99", "100", "101"]);
    expect(decimalPoint.candidates.map((candidate) => candidate.value)).toEqual(["0.0011", "0.0012", "0.0013"]);
  });

  test("安全な整数範囲を超えるリテラルは推測せず無視する", () => {
    expect(points("const allowed = count <= 9007199254740993;")).toEqual([]);
  });

  test("実行時に変わらないリテラル同士の比較は無視する", () => {
    expect(points("const allowed = 3 < 4;")).toEqual([]);
  });

  test("Zodチェーンのmin・maxを個別の境界として抽出する", () => {
    const extracted = points("const schema = z.string().min(3).max(10);");
    expect(extracted.map((point) => point.expression)).toEqual([
      "z.string().min(3)",
      "z.string().min(3).max(10)",
    ]);
    expect(extracted[0].candidates.map((candidate) => candidate.value)).toEqual(["length 2", "length 3", "length 4"]);
    expect(extracted[0].candidates.map((candidate) => candidate.literal)).toEqual(['"xx"', '"xxx"', '"xxxx"']);
    expect(extracted[1].candidates.map((candidate) => candidate.value)).toEqual(["length 9", "length 10", "length 11"]);
    expect(extracted[1].candidates.map((candidate) => candidate.valid)).toEqual([true, true, false]);
  });

  test("Zod由来でないmin/maxメソッドは境界として扱わない", () => {
    expect(points("const value = anything.min(3).max(10);")).toEqual([]);
  });

  test("配列長の候補を実際の配列リテラルで生成する", () => {
    const [point] = points("const schema = z.array(z.string()).min(2);");
    expect(point.kind).toBe("array");
    expect(point.candidates.map((candidate) => candidate.literal)).toEqual(["[1]", "[1,2]", "[1,2,3]"]);
  });

  test("Zod import aliasとmultilineチェーンを抽出する", () => {
    const extracted = points('import { z as schema } from "zod";\nconst value = schema.string()\n  .min(3)\n  .max(10);');
    expect(extracted).toHaveLength(2);
    expect(extracted[0].kind).toBe("string");
  });

  test("Zodの符号制約を抽出し、値に依存しない境界にも対応する", () => {
    const extracted = points("const schema = z.number().positive().nonnegative();");
    expect(extracted).toHaveLength(2);
    expect(extracted[0].candidates.map((candidate) => candidate.value)).toEqual(["0", "1"]);
    expect(extracted[1].candidates.map((candidate) => candidate.value)).toEqual(["-1", "0", "1"]);
  });

  test("Hover用Markdownに候補と期待結果を含める", () => {
    const [point] = points("const allowed = count === 2;");
    const markdown = boundaryMarkdown(point);
    expect(markdown).toContain("count === 2");
    expect(markdown).toContain("| `1` | invalid");
    expect(markdown).toContain("| `2` | valid");
    expect(markdown).toContain("| `3` | invalid");
  });

  test("大量ファイル読取時も最大並列数を超えない", async () => {
    let active = 0;
    let maxActive = 0;
    const result = await mapWithConcurrency(Array.from({ length: 64 }, (_, index) => index), 8, async (index) => {
      active += 1;
      maxActive = Math.max(maxActive, active);
      await new Promise((resolve) => setTimeout(resolve, 2));
      active -= 1;
      return index * 2;
    });

    expect(maxActive).toBeLessThanOrEqual(8);
    expect(result).toEqual(Array.from({ length: 64 }, (_, index) => index * 2));
  });
});
