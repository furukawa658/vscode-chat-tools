import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { analyzeIssue } from "../../../src/shintoghi/issue-readiness/core";

// 期待値を更新するときは、差分を人が確認してからコミットする
const directory = import.meta.dir;
for (const file of readdirSync(directory).filter((name) => name.endsWith(".json") && !name.endsWith(".expected.json"))) {
  const fixture = JSON.parse(readFileSync(join(directory, file), "utf8"));
  const expected = Object.fromEntries(Object.entries(fixture.variants as Record<string, { title: string; body: string }>).map(([name, draft]) => {
    const { result } = analyzeIssue({ ...draft, repositoryPath: "." });
    return [name, { level: result.level, findings: result.findings.map((finding) => `${finding.level} ${finding.id}`) }];
  }));
  writeFileSync(join(directory, file.replace(/\.json$/, ".expected.json")), `${JSON.stringify(expected, null, 2)}\n`);
  console.log(file, JSON.stringify(expected));
}
