import { describe, expect, test } from "bun:test";
import { binaryFileName, parseMemoryResult } from "../src/mem-presser/runtime";
const valid = JSON.stringify({ schemaVersion: 1, operation: "trim", scope: "currentWindow", processCount: 4, successfulCount: 3, deniedCount: 1, beforeWorkingSetBytes: 2_000_000_000, afterWorkingSetBytes: 1_500_000_000, reclaimedBytes: 500_000_000 });
describe("MemPresser runtime", () => {
  test("selects the matching Windows binary", () => { expect(binaryFileName("win32", "x64")).toBe("mem-presser-win32-x64.exe"); expect(binaryFileName("win32", "arm64")).toBe("mem-presser-win32-arm64.exe"); expect(binaryFileName("linux", "x64")).toBeUndefined(); });
  test("parses the native JSON contract", () => { expect(parseMemoryResult(valid)).toMatchObject({ operation: "trim", scope: "currentWindow", reclaimedBytes: 500_000_000 }); });
  test("rejects incomplete or incompatible results", () => { expect(() => parseMemoryResult("{}")).toThrow("invalid result JSON"); expect(() => parseMemoryResult("not json")).toThrow("invalid result JSON"); expect(() => parseMemoryResult(valid.replace('"schemaVersion":1', '"schemaVersion":2'))).toThrow("unsupported schema"); });
});
