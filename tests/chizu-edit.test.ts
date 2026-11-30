import { describe, expect, test } from "bun:test";
import { replaceSymbolText } from "../src/chizu/edit";
import type { AstSymbol } from "../src/chizu/ast";

const symbols: AstSymbol[] = [
  { name: "run", kind: "function", signature: "export function run()", startLine: 0, endLine: 2, startIndex: 0, endIndex: 37, children: [] },
];

describe("Chizu guarded edit", () => {
  test("replaces exactly one symbol range", () => {
    const source = "export function run() {\n  return 1;\n}\nconst tail = 2;\n";
    expect(replaceSymbolText(source, symbols, "run", "export function run() { return 2; }")).toEqual({
      text: "export function run() { return 2; }\nconst tail = 2;\n",
      startIndex: 0,
      oldEndIndex: source.indexOf("\nconst"),
    });
  });

  test("rejects unknown or ambiguous symbol names", () => {
    const source = "export function run() {}";
    expect(() => replaceSymbolText(source, symbols, "missing", "x")).toThrow("not found");
    expect(() => replaceSymbolText(source, [...symbols, { ...symbols[0] }], "run", "x")).toThrow("matches multiple");
  });
});
