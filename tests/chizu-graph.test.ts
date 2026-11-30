import { describe, expect, test } from "bun:test";
import { analyzeArchitecture, rankGraph, resolveDependencyGraph } from "../src/chizu/graph";

describe("Chizu dependency graph", () => {
  const edges = new Map<string, Set<string>>([
    ["src/api/controller.ts", new Set(["src/service/order.ts", "src/domain/order.ts"])],
    ["src/service/order.ts", new Set(["src/domain/order.ts"])],
    ["src/domain/order.ts", new Set(["src/api/controller.ts"])],
  ]);
  test("resolves relative imports and index files", () => {
    const graph = resolveDependencyGraph({ "src/api/controller.ts": ["../service/order", "../domain/order.ts", "external-package"] }, ["src/api/controller.ts", "src/service/order.ts", "src/domain/order.ts"]);
    expect([...(graph.get("src/api/controller.ts") ?? [])]).toEqual(["src/service/order.ts", "src/domain/order.ts"]);
  });

  test("ranks the most depended-on files first", () => {
    const ranked = rankGraph(edges, 15);
    expect(ranked[0].filePath).toBe("src/domain/order.ts");
    expect(ranked.find((item) => item.filePath === "src/domain/order.ts")!.incoming).toBe(2);
  });
  test("detects cycles and forbidden layer edges", () => {
    const result = analyzeArchitecture(edges, [{ from: "src/domain/**", disallowTo: ["src/api/**", "src/service/**"] }]);
    expect(result.cycles).toEqual([["src/api/controller.ts", "src/domain/order.ts", "src/service/order.ts"]]);
    expect(result.layerViolations).toEqual([{ from: "src/domain/order.ts", to: "src/api/controller.ts", rule: "src/domain/**" }]);
  });
});
