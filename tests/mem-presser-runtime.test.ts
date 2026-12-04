import { describe, expect, test } from "bun:test";
import { binaryFileName, formatMemorySize, parseMemoryResult, processBreakdown } from "../src/mem-presser/runtime";
const valid = JSON.stringify({ schemaVersion: 2, operation: "trim", scope: "currentWindow", processCount: 4, successfulCount: 3, deniedCount: 1, beforeWorkingSetBytes: 2_000_000_000, afterWorkingSetBytes: 1_500_000_000, reclaimedBytes: 500_000_000, processes: [{ pid: 10, executable: "Code.exe", workingSetBytes: 1_200_000_000 }] });
describe("Mempressor runtime", () => {
  test("selects the matching Windows binary", () => { expect(binaryFileName("win32", "x64")).toBe("mem-presser-win32-x64.exe"); expect(binaryFileName("win32", "arm64")).toBe("mem-presser-win32-arm64.exe"); expect(binaryFileName("linux", "x64")).toBeUndefined(); });
  test("parses the native JSON contract", () => { expect(parseMemoryResult(valid)).toMatchObject({ operation: "trim", scope: "currentWindow", reclaimedBytes: 500_000_000, processes: [{ executable: "Code.exe" }] }); });
  test("formats memory and process details for the status tooltip", () => { expect(formatMemorySize(1_500_000_000)).toBe("1.4 GB"); expect(processBreakdown(parseMemoryResult(valid).processes)).toEqual(["Code.exe: 1.1 GB"]); });
  test("rejects incomplete or incompatible results", () => { expect(() => parseMemoryResult("{}")).toThrow("invalid result JSON"); expect(() => parseMemoryResult("not json")).toThrow("invalid result JSON"); expect(() => parseMemoryResult(valid.replace('"schemaVersion":2', '"schemaVersion":1'))).toThrow("unsupported schema"); expect(() => parseMemoryResult(valid.replace('"workingSetBytes":1200000000', '"workingSetBytes":-1'))).toThrow("invalid result JSON"); });
});
