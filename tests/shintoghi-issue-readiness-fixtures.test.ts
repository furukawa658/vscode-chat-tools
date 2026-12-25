import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { analyzeIssue } from "../src/shintoghi/issue-readiness/core";

const directory = join(import.meta.dir, "fixtures", "issue-readiness");
const read = (file: string) => JSON.parse(readFileSync(join(directory, file), "utf8"));
const names = readdirSync(directory).filter((file) => file.endsWith(".json") && !file.endsWith(".expected.json"));
const analyze = (file: string, variant = "raw") => analyzeIssue({ ...read(file).variants[variant], repositoryPath: "." }).result;

describe("Issue Readiness fixtures", () => {
  test.each(names)("%s returns the reviewed level, finding IDs, and order", (file) => {
    const expected = read(file.replace(/\.json$/, ".expected.json"));
    for (const variant of Object.keys(read(file).variants)) {
      const result = analyze(file, variant);
      expect({ level: result.level, findings: result.findings.map((finding) => `${finding.level} ${finding.id}`) }).toEqual(expected[variant]);
      expect(analyze(file, variant)).toEqual(result);
    }
  });

  test("asks about data contracts without requiring internal method names", () => {
    const result = analyze("contract-without-compatibility.json");
    expect(result.level).toBe("blocked");
    expect(result.findings.some((finding) => finding.level === "question" && finding.field === "data-types")).toBe(true);
  });

  test("blocks on caller compatibility and the environment matrix", () => {
    for (const variant of ["raw", "structured"]) {
      const blockers = analyze("startup-environments.json", variant).findings.filter((finding) => finding.level === "blocker");
      expect(blockers.map((finding) => finding.ruleId)).toEqual(expect.arrayContaining(["environment-missing", "signature-change-unstated"]));
      expect(blockers.find((finding) => finding.ruleId === "environment-missing")!.message).toContain("Production");
    }
  });

  test("names the data conversion contracts", () => {
    const result = analyze("data-conversion.json");
    const signature = result.findings.find((finding) => finding.id === "signature-change-unstated:1")!;
    expect(signature.level).toBe("blocker");
    for (const term of ["decimal", "精度", "IEntityTypeConfiguration"]) expect(signature.message).toContain(term);
    expect(result.findings.some((finding) => finding.field === "data-types")).toBe(true);
  });

  test("unresolved items never become acceptance criteria", () => {
    const result = analyze("unknowns-only.json");
    expect(result.acceptanceItems).toEqual([]);
    expect(result.unknowns).toEqual(["送信先はTBD", "再送回数は要確認"]);
  });
});
