import { describe, expect, test } from "bun:test";
import { changedSymbols, parseUnifiedDiff } from "../src/chizu/diff";
import type { AstSymbol } from "../src/chizu/ast";

describe("Chizu diff impact", () => {
  test("parses added and removed zero-context hunks", () => {
    const hunks = parseUnifiedDiff(`diff --git a/src/order.ts b/src/order.ts\nindex 1..2 100644\n--- a/src/order.ts\n+++ b/src/order.ts\n@@ -5,2 +5,3 @@ export function createOrder() {\n-old\n+new\n+extra\n`);
    expect(hunks).toEqual([{ filePath: "src/order.ts", oldStart: 5, oldCount: 2, newStart: 5, newCount: 3 }]);
  });

  test("returns only symbols overlapping changed lines", () => {
    const symbols: AstSymbol[] = [
      { name: "createOrder", kind: "function", signature: "function createOrder()", startLine: 2, endLine: 8, startIndex: 0, endIndex: 20, children: [] },
      { name: "deleteOrder", kind: "function", signature: "function deleteOrder()", startLine: 12, endLine: 20, startIndex: 30, endIndex: 50, children: [] },
    ];
    const changed = changedSymbols(symbols, [{ filePath: "src/order.ts", oldStart: 4, oldCount: 2, newStart: 4, newCount: 2 }]);
    expect(changed.map((symbol) => symbol.name)).toEqual(["createOrder"]);
  });
});
