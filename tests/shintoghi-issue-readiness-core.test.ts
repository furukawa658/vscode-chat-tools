import { describe, expect, test } from "bun:test";
import { findContracts } from "../src/shintoghi/issue-readiness/contracts";
import { analyzeIssue } from "../src/shintoghi/issue-readiness/core";
import type { IssueReadinessPolicy } from "../src/shintoghi/issue-readiness/types";

const analyze = (body: string, title = "対象の変更", policy?: IssueReadinessPolicy) => analyzeIssue({ title, body, repositoryPath: ".", policy });
const rules = (body: string, title?: string, policy?: IssueReadinessPolicy) => analyze(body, title, policy).result.findings.map((finding) => finding.ruleId);

describe("Issue Readiness core", () => {
  test("reads headings in any order, bold headings, nested details, and CRLF", () => {
    const body = "## 対象範囲\r\n- 一覧\r\n\r\n**完了条件**\r\n- [ ] 件数が表示される\r\n  - 確認: `bun test` (Windows)\r\n- [ ] \r\n## 目的\r\n利用者が件数を把握する。\r\n";
    const { result } = analyze(body);
    expect(result.acceptanceItems).toEqual([{ statement: "件数が表示される", evidenceKind: "command", evidence: "bun test", environments: ["Windows"] }]);
  });

  test("ignores code fences and HTML comments for unknowns and contracts", () => {
    const body = "## 目的\n説明を直す。\n\n```sh\ngh issue create # TBD If-Match SELECT\n```\n<!-- 要確認: テンプレートの注記 -->\n";
    const found = rules(body);
    expect(found).not.toContain("unresolved-unknown");
    expect(found).not.toContain("signature-change-unstated");
  });

  test("does not treat 未定義 as an unresolved item", () => {
    expect(rules("## 目的\n未定義の値を表示しないようにする。")).not.toContain("unresolved-unknown");
    expect(rules("## 目的\n出力先は未定です。")).toContain("unresolved-unknown");
    expect(rules("## 確認事項\n- なし")).not.toContain("unresolved-unknown");
  });

  test("detects credential-like values without echoing them or building a draft", () => {
    const secret = `ghp_${"a1B2".repeat(9)}`;
    const { result } = analyze(`## 目的\nトークン ${secret} で接続する。`);
    const finding = result.findings.find((item) => item.ruleId === "secret-like-content")!;
    expect(finding.message).not.toContain(secret);
    expect(result.proposedDraft).toBeUndefined();
  });

  test("honors policy switches but never suppresses credentials", () => {
    const found = rules("## 目的\nx", "", { requireScope: false, requireEnvironmentMatrix: false, minimumAcceptanceItems: 0, ignoredRules: ["title-missing"], requiredFields: ["影響"] });
    expect(found).not.toContain("scope-missing");
    expect(found).not.toContain("environment-missing");
    expect(found).not.toContain("acceptance-missing");
    expect(found).not.toContain("title-missing");
    expect(found).toContain("required-field-missing");
    expect(rules("## 目的\nx\n## 影響\n画面のみ", "t", { requiredFields: ["影響"] })).not.toContain("required-field-missing");
  });

  test("flags ambiguous acceptance criteria", () => {
    expect(rules("## 完了条件\n- 適切にエラーを表示することをテストする")).toContain("ambiguous-acceptance");
  });

  test("classifies contract mentions", () => {
    const contracts = findContracts("DTOの列を追加し、POST /orders が 201を返す。Services/A.cs。SQL Server と SQLite");
    expect(contracts.categories).toEqual(["code", "dto", "http"]);
    expect(contracts.environments).toEqual(["SQL Server", "SQLite"]);
  });

  test("appends only missing sections and stays blocked until placeholders are filled", () => {
    const original = "参照: #12 https://example.com/spec\n\n## 完了条件\n- [ ] 3秒以内に表示する\n";
    const { result, additions } = analyze(original);
    expect(result.proposedDraft!.startsWith(original)).toBe(true);
    expect(additions.map((item) => item.field)).toContain("acceptance-evidence");
    const again = analyze(result.proposedDraft!);
    expect(again.result.level).toBe("blocked");
    expect(again.result.findings.map((item) => item.ruleId)).toContain("acceptance-evidence-missing");
    expect(again.additions).toEqual([]);
  });

  test("becomes ready when the proposed sections are filled by a person", () => {
    const draft = analyze("## 目的\n一覧を速くする。\n\n## 完了条件\n- [ ] 3秒以内に表示する\n").result.proposedDraft!;
    const answers: Record<string, string> = {
      "現在の動き": "10秒かかる", "変更後の動き": "3秒以内", "コマンド・テスト・手動確認": "`bun test`", "環境": "Windows",
      "変更してよい機能・ファイル": "一覧画面", "確認内容": "表示時間", "環境名": "Windows",
    };
    const filled = draft.replace(/（要記入: ([^）]+)）/g, (_, hint: string) => answers[hint] ?? "変更なしで動く");
    expect(analyze(filled).result.findings).toEqual([]);
  });

  test("redacts credential-like text from every finding and allows ordinary wording", () => {
    const { result } = analyze("## 完了条件\n- password=abcd1234efgh で接続できる");
    expect(result.findings.map((item) => item.message).join()).not.toContain("abcd1234efgh");
    expect(rules("## 目的\npassword: required")).not.toContain("secret-like-content");
  });

  test("stays linear on long unbroken text", () => {
    const long = "a".repeat(300_000);
    const spaces = " ".repeat(300_000);
    const body = `${long}\n**a**${spaces}x\n要確認${spaces}x\n## 未確定事項\n- 現時点${spaces}x\n${"（要記入".repeat(20_000)}\n${"IAb<".repeat(50_000)}`;
    const started = performance.now();
    analyze(body);
    expect(performance.now() - started).toBeLessThan(5_000);
  }, 20_000);

  test("reads issue forms, BOM, inline comment markers, and combined headings", () => {
    const form = "\uFEFF### 目的\n\n_No response_\n\n### 対象範囲\n\n_No response_\n";
    expect(rules(form)).toEqual(expect.arrayContaining(["outcome-missing", "scope-missing"]));
    const found = rules("\uFEFF## 対象範囲\n- 画面\n## 完了条件と検証\n- テンプレートの `<!--` が表示されないことをテストする\n");
    expect(found).not.toContain("scope-missing");
    expect(found).not.toContain("acceptance-missing");
  });

  test("separates business words and empty answers from unresolved items", () => {
    const level = (body: string) => analyze(body).result.findings.find((item) => item.ruleId === "unresolved-unknown")?.level;
    expect(level("## 目的\n未確定の伝票は一覧に表示しない。")).toBe("question");
    expect(level("## 目的\nTODOアプリの一覧を速くする。")).toBe("question");
    expect(level("## 目的\n送信先は未定。")).toBe("blocker");
    for (const answer of ["特になし", "特にありません", "なし（確認済み）", "None known", "_No response_", "現時点ではなし", "未確定事項はありません。", "None at this time.", "No open questions."]) {
      expect(level(`## 未確定事項\n- ${answer}`)).toBeUndefined();
    }
    expect(level("## 現状\n仕訳が未確定でも印刷できてしまう。")).toBe("question");
    expect(level("## 現状\n要確認フラグが付いた伝票も同様である。")).toBe("question");
  });

  test("treats every out-of-scope heading style as out of scope", () => {
    for (const heading of ["スコープ外", "非スコープ", "Not in scope"]) {
      const found = rules(`## ${heading}\n- 画面\n`);
      expect(found).toContain("scope-missing");
      expect(found).not.toContain("out-of-scope-missing-for-contract-change");
    }
  });

  test("finds JSON credentials but not code references", () => {
    expect(rules('## 目的\n{"password": "Hunter2Hunter2x"}')).toContain("secret-like-content");
    expect(rules("## 目的\n`Password = txtPassword1.Text` を直す")).not.toContain("secret-like-content");
  });

  test("uses English sections for English drafts", () => {
    const { additions } = analyze("Nothing here yet", "Add export");
    expect(additions.map((item) => item.heading)).toEqual(expect.arrayContaining(["Acceptance criteria", "Scope"]));
  });
});
