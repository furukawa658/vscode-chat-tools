import { describe, expect, test } from "bun:test";
import { join, resolve } from "node:path";
import { buildProjectTree, callerNodeKey, relativeWorkspacePath } from "../src/chizu/model";

describe("Chizu project map", () => {
  test("builds a compact depth-limited tree from workspace-relative files", () => {
    const tree = buildProjectTree([
      "README.md",
      "src/api/server.ts",
      "src/domain/order.ts",
      "src/domain/order.test.ts",
    ], 3);

    expect(tree).toBe([
      ".",
      "├─ README.md",
      "└─ src/",
      "   ├─ api/",
      "   │  └─ server.ts",
      "   └─ domain/",
      "      ├─ order.test.ts",
      "      └─ order.ts",
    ].join("\n"));
  });

  test("collapses files below the configured maximum depth", () => {
    const tree = buildProjectTree(["src/api/http/server.ts", "src/api/client.ts"], 2);
    expect(tree).toContain("src/");
    expect(tree).toContain("api/… (+2 files)");
    expect(tree).not.toContain("server.ts");
  });

  test("normalizes workspace paths and rejects escaping paths", () => {
    const workspace = resolve("test-workspace");
    expect(relativeWorkspacePath(workspace, join(workspace, "src", "app.ts"))).toBe("src/app.ts");
    expect(() => relativeWorkspacePath(workspace, join(workspace, "..", "secret.ts"))).toThrow("outside the workspace");
  });

  test("uses caller locations as stable recursion keys", () => {
    expect(callerNodeKey("src/app.ts", { line: 12, character: 4 })).toBe("src/app.ts:12:4");
  });
});
