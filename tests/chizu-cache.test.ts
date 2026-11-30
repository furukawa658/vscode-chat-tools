import { describe, expect, test } from "bun:test";
import { AstCache } from "../src/chizu/cache";
import type { AstExtraction } from "../src/chizu/ast";

function extraction(name: string): AstExtraction {
  return { status: "ready", language: "typescript", hasSyntaxErrors: false, symbols: [{ name, kind: "function", signature: `function ${name}()`, startLine: 0, endLine: 0, startIndex: 0, endIndex: 10, children: [] }] };
}

describe("Chizu AST cache", () => {
  test("reuses the same document version and invalidates changed versions", async () => {
    let parses = 0;
    const cache = new AstCache({ extract: async () => { parses += 1; return extraction(`v${parses}`); } });
    const first = await cache.get("/repo/src/a.ts", "doc:7");
    const second = await cache.get("/repo/src/a.ts", "doc:7");
    const third = await cache.get("/repo/src/a.ts", "doc:8");
    expect(second).toBe(first);
    expect(third).not.toBe(first);
    expect(parses).toBe(2);
  });

  test("invalidates one file or the complete cache", async () => {
    let parses = 0;
    const cache = new AstCache({ extract: async () => { parses += 1; return extraction(`v${parses}`); } });
    await cache.get("/repo/src/a.ts", "doc:1");
    await cache.get("/repo/src/b.ts", "doc:1");
    cache.invalidate("/repo/src/a.ts");
    await cache.get("/repo/src/a.ts", "doc:1");
    expect(parses).toBe(3);
    cache.clear();
    await cache.get("/repo/src/b.ts", "doc:1");
    expect(parses).toBe(4);
  });
});
