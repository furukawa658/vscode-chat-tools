import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { extractSourcesWithAst } from "../src/shitatame/ast";
import { detectDrift, emptyDocument, extractFile, mergeDrift, mergeObservedDrifts, narrativeFromMarkdown, renderDriftReport, renderUnitMarkdown, resolveWorkspaceOutputPath } from "../src/shitatame/core";

const parserRoot = join(import.meta.dir, "..", "node_modules");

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

describe("Shitatame AST extraction", () => {
  test("joins FluentValidation from a separate source file", async () => {
    const units = await extractSourcesWithAst([
      { filePath: "src/OrderDto.cs", code: "public sealed class OrderDto { public string Name { get; set; } }" },
      { filePath: "src/OrderValidator.cs", code: "public sealed class OrderValidator : AbstractValidator<OrderDto> { public OrderValidator() { RuleFor(x => x.Name).NotEmpty().MaximumLength(50); } }" },
    ], parserRoot);
    const dto = units.find((unit) => unit.unitId === "SCREEN-OrderDto");
    expect(dto?.extracted.fields[0]).toMatchObject({ physicalName: "Name", required: true, maxLength: 50 });
    expect(dto?.sourceFiles).toEqual(["src/OrderDto.cs", "src/OrderValidator.cs"]);
  });

  test("extracts positional C# records and DataAnnotations", async () => {
    const [unit] = await extractSourcesWithAst([
      { filePath: "src/CustomerRequest.cs", code: `public sealed record CustomerRequest([Required] string Name, [Range(1, 150)] int Age);` },
    ], parserRoot);
    expect(unit.extracted.fields).toEqual([
      { physicalName: "Name", dataType: "string", required: true, maxLength: undefined, rangeMin: undefined, rangeMax: undefined, pattern: undefined },
      { physicalName: "Age", dataType: "int", required: true, maxLength: undefined, rangeMin: "1", rangeMax: "150", pattern: undefined },
    ]);
  });

  test("extracts typed request and response references from Minimal API", async () => {
    const [unit] = await extractSourcesWithAst([
      { filePath: "src/Program.cs", code: `app.MapPost("/api/orders", (CreateOrderRequest request) => TypedResults.Ok<OrderResponse>());` },
    ], parserRoot);
    expect(unit.extracted.endpoint).toMatchObject({
      method: "POST",
      path: "/api/orders",
      requestTypes: ["CreateOrderRequest"],
      responseTypes: ["OrderResponse"],
    });
  });

  test("extracts state transitions and ignores code-like text in strings", async () => {
    const units = await extractSourcesWithAst([
      { filePath: "src/OrderService.cs", code: `
        public class OrderService {
          string Example = ".MapGet(\\\"/fake\\\", () => Results.Ok());";
          public void Approve(OrderEntity order) {
            if (order.Status == OrderStatus.Draft) { order.Status = OrderStatus.Approved; }
          }
        }
      ` },
    ], parserRoot);
    expect(units.filter((unit) => unit.category === "api")).toHaveLength(0);
    expect(units.find((unit) => unit.unitId === "STATE-OrderService")?.extracted.stateTransitions).toEqual([
      { from: "OrderStatus.Draft", to: "OrderStatus.Approved", trigger: "order.Status == OrderStatus.Draft" },
    ]);
  });

  test("extracts State and Phase transitions by matching the guarded property", async () => {
    const units = await extractSourcesWithAst([
      { filePath: "src/LoanService.cs", code: `public class LoanService { public void Move(LoanEntity loan) { if (loan.State == LoanState.Pending) { loan.State = LoanState.Active; } if (loan.Phase == Phase.New) { loan.Phase = Phase.Done; } } }` },
    ], parserRoot);
    expect(units.find((unit) => unit.unitId === "STATE-LoanService")?.extracted.stateTransitions).toEqual([
      { from: "LoanState.Pending", to: "LoanState.Active", trigger: "loan.State == LoanState.Pending" },
      { from: "Phase.New", to: "Phase.Done", trigger: "loan.Phase == Phase.New" },
    ]);
  });

  test("uses JSDoc and SQL AST for logical names and structured columns", async () => {
    const units = await extractSourcesWithAst([
      { filePath: "src/customer.ts", code: `const CustomerSchema = z.object({ /** Customer name */ name: z.string().max(80) });` },
      { filePath: "db/orders.sql", code: `CREATE TABLE orders (id BIGINT NOT NULL, total AS (qty * price), CONSTRAINT pk_orders PRIMARY KEY (id));` },
    ], parserRoot);
    expect(units.find((unit) => unit.unitId === "SCREEN-CustomerSchema")?.extracted.fields[0].logicalName).toBe("Customer name");
    const table = units.find((unit) => unit.unitId === "TBL-orders");
    expect(table?.extracted.fields.map((field) => field.physicalName)).toEqual(["id"]);
  });
});

describe("Shitatame paths", () => {
  test("keeps generated output inside the workspace", () => {
    const workspace = join(import.meta.dir, "workspace-fixture");
    expect(resolveWorkspaceOutputPath(workspace, "docs/basic-design")).toBe(join(workspace, "docs", "basic-design"));
    expect(() => resolveWorkspaceOutputPath(workspace, "../outside")).toThrow("must stay inside");
    expect(() => resolveWorkspaceOutputPath(workspace, join(workspace, "..", "absolute-outside"))).toThrow("must stay inside");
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

  test("sequential save checks retain drift from another source file", () => {
    const a = { unitId: "SCREEN-A", title: "A", category: "screen" as const, sourceFiles: ["src/A.cs"], driftType: "spec_changed" as const, fieldDiffs: [], ruleDiffs: [] };
    const b = { unitId: "SCREEN-B", title: "B", category: "screen" as const, sourceFiles: ["src/B.cs"], driftType: "spec_changed" as const, fieldDiffs: [], ruleDiffs: [] };
    expect(mergeObservedDrifts([a], [b], ["src/B.cs"]).map((drift) => drift.unitId)).toEqual(["SCREEN-A", "SCREEN-B"]);
    expect(mergeObservedDrifts([a, b], [{ ...a }], ["src/A.cs"]).map((drift) => drift.unitId)).toEqual(["SCREEN-B", "SCREEN-A"]);
    expect(mergeObservedDrifts([a, b], [], ["src/B.cs"]).map((drift) => drift.unitId)).toEqual(["SCREEN-A"]);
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

  test("renders a shareable PR report for detected drift", () => {
    const report = renderDriftReport([
      {
        unitId: "SCREEN-OrderDto",
        title: "OrderDto",
        category: "screen",
        sourceFiles: ["src/OrderDto.cs"],
        driftType: "spec_changed",
        fieldDiffs: [{ type: "added", physicalName: "Quantity", details: "Added int (required)" }],
        ruleDiffs: [],
      },
    ]);

    expect(report).toContain("## CodeSpec Sync: Design Drift");
    expect(report).toContain("| Spec changed | `SCREEN-OrderDto` | OrderDto | `src/OrderDto.cs` |");
    expect(report).toContain("- `Quantity`: Added int (required)");
    expect(report).toContain("https://marketplace.visualstudio.com/items?itemName=ShunsukeF.shitatame");
  });

  test("rejects malformed protected narrative markers", () => {
    expect(() => narrativeFromMarkdown("<!-- shitatame:purpose:start -->lost", { businessPurpose: "", operationalNotes: "" })).toThrow("Malformed CodeSpec Sync marker pair");
  });

  test("renders API types, entity diagrams, and state transitions", () => {
    const before = baselineFrom("src/A.cs", "public class ADto { public string Name { get; set; } }");
    const api = before.units["SCREEN-ADto"];
    api.extracted.endpoint = { method: "POST", path: "/api/a", responses: [{ status: 200, description: "OK" }], requestTypes: ["ARequest"], responseTypes: ["AResponse"] };
    api.category = "entity";
    api.extracted.stateTransitions = [{ from: "State.Draft", to: "State.Done", trigger: "approved" }];
    const markdown = renderUnitMarkdown(api, []);
    expect(markdown).toContain("Request types: `ARequest`");
    expect(markdown).toContain("```mermaid\nerDiagram");
    expect(markdown).toContain("stateDiagram-v2");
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
