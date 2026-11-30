import { describe, expect, test } from "bun:test";
import { detectDrift, emptyDocument, extractFile, mergeDrift, renderUnitMarkdown } from "../src/shitatame/core";

const baselineFrom = (filePath: string, code: string) => {
  const document = emptyDocument("sample");
  for (const unit of extractFile(filePath, code)) {
    document.units[unit.unitId] = {
      unitId: unit.unitId,
      category: unit.category,
      title: unit.title,
      sourceFiles: unit.sourceFiles,
      specHash: unit.hash,
      lastSyncedAt: "2026-11-30T00:00:00.000Z",
      extracted: unit.extracted,
      narrative: { businessPurpose: "Human purpose", operationalNotes: "Human notes" },
    };
  }
  return document;
};

describe("Shitatame extraction", () => {
  test("C# DTO and FluentValidation constraints are extracted", () => {
    const units = extractFile("src/OrderDto.cs", `
      public sealed class OrderDto
      {
        public required string Name { get; set; }
        public decimal? Amount { get; set; }
      }
      public sealed class OrderValidator : AbstractValidator<OrderDto>
      {
        public OrderValidator() {
          RuleFor(x => x.Name).NotEmpty().MaximumLength(50);
        }
      }
    `);
    expect(units).toHaveLength(1);
    expect(units[0].unitId).toBe("SCREEN-OrderDto");
    expect(units[0].extracted.fields).toEqual([
      { physicalName: "Name", logicalName: undefined, dataType: "string", required: true, maxLength: 50, minLength: undefined, rangeMin: undefined, rangeMax: undefined, pattern: undefined },
      { physicalName: "Amount", logicalName: undefined, dataType: "decimal", required: false, maxLength: undefined, minLength: undefined, rangeMin: undefined, rangeMax: undefined, pattern: undefined },
    ]);
  });

  test("Minimal API contract is extracted", () => {
    const units = extractFile("src/Program.cs", `app.MapPost("/api/orders", () => Results.Created("/api/orders/1", 1));`);
    expect(units).toHaveLength(1);
    expect(units[0].unitId).toBe("API-POST-api_orders");
    expect(units[0].extracted.endpoint).toEqual({
      method: "POST",
      path: "/api/orders",
      responses: [{ status: 201, description: "Created" }],
    });
  });

  test("Zod fields and constraints are extracted", () => {
    const units = extractFile("src/customer-schema.ts", `
      const CustomerSchema = z.object({
        name: z.string().min(1).max(80),
        age: z.number().min(18).optional(),
        code: z.string().regex(/^[A-Z]+$/)
      });
    `);
    expect(units[0].unitId).toBe("SCREEN-CustomerSchema");
    expect(units[0].extracted.fields.map((field) => ({ name: field.physicalName, required: field.required, max: field.maxLength, rangeMin: field.rangeMin }))).toEqual([
      { name: "name", required: true, max: 80, rangeMin: undefined },
      { name: "age", required: false, max: undefined, rangeMin: "18" },
      { name: "code", required: true, max: undefined, rangeMin: undefined },
    ]);
  });

  test("SQL columns are extracted", () => {
    const units = extractFile("db/create-order.sql", `
      CREATE TABLE orders (
        id BIGINT NOT NULL,
        name NVARCHAR(100) NOT NULL,
        note NVARCHAR(20)
      );
    `);
    expect(units[0].unitId).toBe("TBL-orders");
    expect(units[0].extracted.fields).toHaveLength(3);
    expect(units[0].extracted.fields[1]).toMatchObject({ physicalName: "name", dataType: "NVARCHAR(100)", required: true, maxLength: 100 });
  });
});

describe("Shitatame drift", () => {
  test("a partial scan does not report untouched units as deleted", () => {
    const document = baselineFrom("src/A.cs", "public class ADto { public string Name { get; set; } }");
    document.units["SCREEN-BDto"] = {
      ...document.units["SCREEN-ADto"],
      unitId: "SCREEN-BDto",
      title: "BDto",
      sourceFiles: ["src/B.cs"],
    };
    const current = extractFile("src/A.cs", "public class ADto { public string Name { get; set; } }");
    expect(detectDrift(document, current, { fullScan: false, touchedFiles: ["src/A.cs"] })).toEqual([]);
  });

  test("a changed saved file can remove its own unit", () => {
    const document = baselineFrom("src/A.cs", "public class ADto { public string Name { get; set; } }");
    const drifts = detectDrift(document, [], { fullScan: false, touchedFiles: ["src/A.cs"] });
    expect(drifts.map((drift) => drift.driftType)).toEqual(["deleted_unit"]);
  });

  test("field and rule changes produce structured drift", () => {
    const before = `
      public class OrderDto { public string Name { get; set; } }
      public class V : AbstractValidator<OrderDto> {
        public V() { RuleFor(x => x.Name).NotEmpty().MaximumLength(20).Must(x => x != "bad"); }
      }
    `;
    const after = `
      public class OrderDto { public required string Name { get; set; } public int Quantity { get; set; } }
      public class V : AbstractValidator<OrderDto> {
        public V() { RuleFor(x => x.Name).NotEmpty().MaximumLength(50).Must(x => x != "better"); }
      }
    `;
    const document = baselineFrom("src/OrderDto.cs", before);
    const [drift] = detectDrift(document, extractFile("src/OrderDto.cs", after), { fullScan: false, touchedFiles: ["src/OrderDto.cs"] });
    expect(drift.fieldDiffs.map((item) => item.type)).toEqual(["modified", "added"]);
    expect(drift.ruleDiffs.map((item) => item.type)).toContain("modified");
  });

  test("merge preserves narrative content and writes generated sections", () => {
    const before = baselineFrom("src/A.cs", "public class ADto { public string Name { get; set; } }");
    const [drift] = detectDrift(before, extractFile("src/A.cs", "public class ADto { public string Name { get; set; } public int Age { get; set; } }"), { fullScan: false, touchedFiles: ["src/A.cs"] });
    const merged = mergeDrift(before, drift, "2026-11-30T01:00:00.000Z");
    const unit = merged.units["SCREEN-ADto"];
    expect(unit.narrative.businessPurpose).toBe("Human purpose");
    const markdown = renderUnitMarkdown(unit, []);
    expect(markdown).toContain("<!-- shitatame:purpose:start -->\nHuman purpose");
    expect(markdown).toContain("| `Age` |");
  });
});
