import { describe, expect, test } from "bun:test";
import { callerNodeKey, extendCallerAncestors, isCallerCycle } from "../src/chizu/model";

describe("Chizu caller path cycles", () => {
  test("marks a cycle only in the current ancestry path", () => {
    const root = callerNodeKey("src/a.ts", { line: 1, character: 0 });
    const shared = callerNodeKey("src/shared.ts", { line: 10, character: 2 });
    const left = extendCallerAncestors(new Set([root]), shared);
    const sibling = extendCallerAncestors(new Set([root]), callerNodeKey("src/other.ts", { line: 3, character: 0 }));
    expect(isCallerCycle(left, shared)).toBe(true);
    expect(isCallerCycle(sibling, shared)).toBe(false);
  });

  test("does not mutate the ancestor set owned by a sibling path", () => {
    const root = new Set(["root"]);
    const extended = extendCallerAncestors(root, "child");
    expect([...root]).toEqual(["root"]);
    expect([...extended]).toEqual(["root", "child"]);
  });
});
