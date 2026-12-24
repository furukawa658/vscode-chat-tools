import { expect, test } from "bun:test";
import { buildStructureModel, moveStructuralBlock } from "../src/block-move/mover";

test("builds a movable JSON outline with stable offsets", () => {
  const source = '{\n  "items": [\n    { "name": "alpha" },\n    { "name": "beta" }\n  ]\n}\n';

  const model = buildStructureModel(source, "json");

  expect(model.error).toBeUndefined();
  expect(model.items.map((item) => item.path)).toEqual(["$.items[0]", "$.items[1]"]);
  expect(model.items.map((item) => item.label)).toEqual(["alpha", "beta"]);
  expect(model.items.map((item) => source.slice(item.start, item.end))).toEqual([
    "{ \"name\": \"alpha\" }",
    "{ \"name\": \"beta\" }",
  ]);
});

test("builds a movable YAML outline with source ranges", () => {
  const source = "items:\n  - name: alpha\n  - name: beta\n";

  const model = buildStructureModel(source, "yaml");

  expect(model.error).toBeUndefined();
  expect(model.items.map((item) => item.path)).toEqual(["$.items[0]", "$.items[1]"]);
  expect(model.items.map((item) => item.label)).toEqual(["alpha", "beta"]);
});

test("moves a YAML sequence item with attached comments and preserves slot whitespace", () => {
  const source = [
    "items:",
    "  # alpha docs",
    "  - name: alpha # keep alpha",
    "    enabled: true",
    "",
    "  # beta docs",
    "  - name: beta # keep beta",
    "    enabled: false",
    "tail: unchanged",
    "",
  ].join("\n");
  const offset = source.indexOf("name: beta");

  const result = moveStructuralBlock(source, offset, "up", "yaml");

  expect(result).toEqual({
    changed: true,
    cursorOffset: 25,
    text: [
      "items:",
      "  # beta docs",
      "  - name: beta # keep beta",
      "    enabled: false",
      "",
      "  # alpha docs",
      "  - name: alpha # keep alpha",
      "    enabled: true",
      "tail: unchanged",
      "",
    ].join("\n"),
  });
  expect(result.text.slice(result.cursorOffset)).toStartWith("name: beta");
  expect(result.text.match(/# [a-z]+ docs/g)).toHaveLength(2);
});

test("moves a directly attached YAML comment with its element", () => {
  const source = [
    "items:",
    "  - name: alpha",
    "",
    "  # beta docs",
    "  - name: beta",
    "",
  ].join("\n");

  const result = moveStructuralBlock(source, source.indexOf("name: beta"), "up", "yaml");

  expect(result.text).toContain("  # beta docs\n  - name: beta\n\n  - name: alpha");
});

test("keeps a blank-line-separated YAML comment at its original slot", () => {
  const source = [
    "items:",
    "  - name: alpha",
    "  # section boundary",
    "",
    "  - name: beta",
    "",
  ].join("\n");

  const result = moveStructuralBlock(source, source.indexOf("name: beta"), "up", "yaml");

  expect(result.text).toContain("  - name: beta\n  # section boundary\n\n  - name: alpha");
});

test("moves JSONC array items and repairs commas without changing comments", () => {
  const source = [
    "{",
    "  \"items\": [",
    "    { \"name\": \"alpha\" }, // alpha",
    "    {",
    "      \"name\": \"beta\" // beta field",
    "    }",
    "  ],",
    "  \"tail\": true",
    "}",
    "",
  ].join("\n");

  const result = moveStructuralBlock(source, source.indexOf("beta"), "up", "jsonc");

  expect(result.changed).toBe(true);
  expect(result.text.indexOf("beta")).toBeLessThan(result.text.indexOf("alpha"));
  expect(result.text).toContain("\"name\": \"beta\" // beta field");
  expect(result.text).toContain("} // alpha");
  expect(result.text).not.toContain("}, // alpha");
  expect(JSON.parse(result.text.replace(/\/\/.*$/gm, ""))).toEqual({
    items: [{ name: "beta" }, { name: "alpha" }],
    tail: true,
  });
});

test("resolves a YAML move when the cursor is on an attached leading comment", () => {
  const source = "items:\n  - alpha\n  # beta docs\n  - beta\n";
  const result = moveStructuralBlock(source, source.indexOf("beta docs"), "up", "yaml");

  expect(result.changed).toBe(true);
  expect(result.text).toBe("items:\n  # beta docs\n  - beta\n  - alpha\n");
  expect(result.text.slice(result.cursorOffset)).toStartWith("beta docs");
});

test("tracks a JSONC cursor inside an inline comment after comma changes", () => {
  const source = "{\n  \"items\": [\n    { \"name\": \"alpha\" }, // alpha\n    { \"name\": \"beta\" }\n  ]\n}\n";
  const offset = source.indexOf("// alpha") + 3;
  const result = moveStructuralBlock(source, offset, "down", "jsonc");

  expect(result.changed).toBe(true);
  expect(result.text.slice(result.cursorOffset)).toStartWith("alpha");
  expect(result.text).toContain("} // alpha");
});

test("does not change a block at a boundary", () => {
  const source = "items:\n  - first\n  - second\n";
  const result = moveStructuralBlock(source, source.indexOf("first"), "up", "yaml");
  expect(result).toEqual({ changed: false, text: source, reason: "Already at boundary" });
});

test("does not edit invalid structured text", () => {
  const source = "items:\n  - first: [\n";
  const result = moveStructuralBlock(source, source.indexOf("first"), "down", "yaml");
  expect(result.changed).toBe(false);
  expect(result.text).toBe(source);
  expect(result.reason).toContain("YAML syntax error");
});
