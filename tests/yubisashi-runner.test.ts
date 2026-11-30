import { describe, expect, test } from "bun:test";
import { focusedDotnetCommand, focusedVitestCommand } from "../src/yubisashi/runner";

describe("Yubisashi focused runner", () => {
  test("対象ファイルとテスト名だけでVitestコマンドを作る", () => {
    const result = focusedVitestCommand({ workspaceRoot: "C:/repo", testFile: "tests/order.test.ts", testName: "validates boundary" });
    expect(result.args).toEqual(["run", "tests/order.test.ts", "-t", "validates boundary"]);
  });

  test("空のテスト名は拒否する", () => {
    expect(() => focusedVitestCommand({ workspaceRoot: "C:/repo", testFile: "tests/order.test.ts", testName: "" })).toThrow();
  });

  test("workspace外の絶対パスは拒否する", () => {
    expect(() => focusedVitestCommand({ workspaceRoot: "C:/repo", testFile: "C:/other/test.ts", testName: "edge" })).toThrow();
  });

  test("xUnitはプロジェクトと完全名フィルターだけで実行する", () => {
    const result = focusedDotnetCommand({ workspaceRoot: "C:/repo", projectFile: "tests/Order.Tests.csproj", testName: "OrderTests.CheckBoundary" });
    expect(result.args).toEqual(["test", "tests/Order.Tests.csproj", "--filter", "FullyQualifiedName~OrderTests.CheckBoundary", "--no-restore"]);
  });
});
