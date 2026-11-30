import { describe, expect, test } from "bun:test";
import { detectContractDrift, extractCSharpBoundaryPoints, extractCSharpBounds, extractOpenApiBounds, extractSqlBounds, normalizeDomainKey, typescriptBounds } from "../src/yubisashi/contracts";

describe("Yubisashi contract adapters", () => {
  test("OpenAPI YAMLの境界と行番号を抽出する", () => {
    const bounds = extractOpenApiBounds(`components:\n  schemas:\n    Order:\n      properties:\n        orderCode:\n          type: string\n          maxLength: 50\n`);
    expect(bounds).toHaveLength(1);
    expect(bounds[0]).toMatchObject({ domainKey: "order_code", kind: "maxLength", value: 50, line: 7 });
  });

  test("C# FluentValidationとEF Coreを抽出する", () => {
    const text = "RuleFor(x => x.OrderCode).MaximumLength(50);\nbuilder.Property(x => x.Amount).HasMaxLength(30);";
    const bounds = extractCSharpBounds(text);
    expect(bounds.map((bound) => [bound.property, bound.kind, bound.value])).toEqual([["OrderCode", "maxLength", 50], ["Amount", "maxLength", 30]]);
  });

  test("SQL DDLとEF Migrationの長さ制約を抽出する", () => {
    const sql = "CREATE TABLE Orders (OrderCode VARCHAR(30), Amount DECIMAL(10,2));";
    expect(extractSqlBounds(sql).map((bound) => bound.kind).sort()).toEqual(["maxLength", "maximum"]);
    const migration = 'builder.Property(x => x.OrderCode).HasMaxLength(30);';
    expect(extractSqlBounds(migration)[0]).toMatchObject({ domainKey: "order_code", value: 30 });
  });

  test("TypeScript、OpenAPI、C#、DBの同一キーだけでドリフトを出す", () => {
    const bounds = [
      ...typescriptBounds("const orderCode = z.string().max(50);"),
      ...extractOpenApiBounds("properties:\n      orderCode:\n        maxLength: 50\n"),
      ...extractCSharpBounds("RuleFor(x => x.OrderCode).MaximumLength(50);"),
      ...extractSqlBounds("CREATE TABLE Orders (OrderCode VARCHAR(30));"),
    ];
    const [drift] = detectContractDrift(bounds);
    expect(drift.domainKey).toBe("order_code");
    expect(drift.values.sort((a, b) => a - b)).toEqual([30, 50]);
    expect(drift.layers.map((bound) => bound.layer)).toEqual(expect.arrayContaining(["typescript", "openapi", "csharp", "database"]));
  });

  test("C#制約を型付き境界と実際の文字列候補へ変換する", () => {
    const text = "RuleFor(x => x.OrderCode).MaximumLength(3);";
    const [point] = extractCSharpBoundaryPoints(text);
    expect(point.source).toBe("csharp");
    expect(point.candidates.map((candidate) => candidate.literal)).toEqual(['"xx"', '"xxx"', '"xxxx"']);
  });

  test("multiline・alias・Zod object propertyを4層契約へ抽出する", () => {
    const bounds = typescriptBounds('import * as zod from "zod";\nconst Input = zod.object({ orderCode: zod.string()\n  .min(3)\n  .max(10) });');
    expect(bounds.map((bound) => [bound.property, bound.kind, bound.value]).sort((a, b) => String(a[1]).localeCompare(String(b[1])))).toEqual([["orderCode", "maxLength", 10], ["orderCode", "minLength", 3]]);
  });

  test("EF/SQL DECIMAL精度の最大境界を抽出する", () => {
    const csharp = extractCSharpBounds("builder.Property(x => x.Amount).HasPrecision(5, 2);");
    const sql = extractSqlBounds("Amount DECIMAL(5,2)");
    expect(csharp[0]).toMatchObject({ kind: "maximum", value: 999.99 });
    expect(sql[0]).toMatchObject({ kind: "maximum", value: 999.99 });
  });

  test("名寄せできないキーは別々に保持する", () => {
    expect(normalizeDomainKey("OrderCode")).toBe("order_code");
    expect(normalizeDomainKey("order-code")).toBe("order_code");
    expect(detectContractDrift([{ layer: "openapi", domainKey: "a", property: "a", kind: "maxLength", value: 1, expression: "a" }, { layer: "database", domainKey: "b", property: "b", kind: "maxLength", value: 2, expression: "b" }])).toEqual([]);
  });
});
