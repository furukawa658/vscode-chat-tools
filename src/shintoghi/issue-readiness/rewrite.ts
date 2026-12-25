import { findContracts } from "./contracts";
import { headingKey, type ParsedDocument } from "./parser";
import type { Language } from "./rules";
import type { AcceptanceItem, DraftAddition, ReadinessFinding } from "./types";

/** 不足している節だけを組み立てる。原文には触れない */
export function buildAdditions(document: ParsedDocument, findings: ReadinessFinding[], acceptance: AcceptanceItem[], language: Language): DraftAddition[] {
  const t = (ja: string, en: string) => (language === "ja" ? ja : en);
  const blank = (hint: string) => t(`（要記入: ${hint}）`, `(to be filled: ${hint})`);
  const rules = new Set(findings.map((finding) => finding.ruleId));
  const existing = new Set(document.headings.map(headingKey));
  const additions: DraftAddition[] = [];
  const section = (field: string, heading: string, content: string) => {
    const key = headingKey(heading);
    if (key && existing.has(key)) return;
    additions.push({ field, heading, content: `## ${heading}\n\n${content}\n` });
  };

  if (rules.has("outcome-missing")) section("outcome", t("目的", "Purpose"), blank(t("誰の何を解決するか", "whose problem is solved")));
  if (rules.has("current-state-missing")) section("current-state", t("現状", "Current behavior"), blank(t("現在の動き", "how it behaves today")));
  if (rules.has("expected-state-missing")) section("expected-state", t("期待する状態", "Expected behavior"), blank(t("変更後の動き", "how it should behave")));
  if (rules.has("acceptance-missing")) section("acceptance", t("完了条件", "Acceptance criteria"), `- [ ] ${blank(t("観測できる結果", "observable result"))}`);
  if (rules.has("acceptance-evidence-missing")) {
    const rows = acceptance.filter((item) => !item.evidence)
      .map((item) => `| ${item.statement.replaceAll("|", "\\|")} | ${blank(t("コマンド・テスト・手動確認", "command, test, or manual check"))} | ${blank(t("環境", "environment"))} |`);
    section("acceptance-evidence", t("確認方法", "Verification"), [
      t("| 完了条件 | 確認方法 | 対象環境 |", "| Criterion | Verification | Environment |"),
      "| --- | --- | --- |",
      ...rows,
    ].join("\n"));
  }
  if (rules.has("scope-missing")) section("scope", t("対象範囲", "Scope"), `- ${blank(t("変更してよい機能・ファイル", "features or files that may change"))}`);
  if (rules.has("environment-missing")) {
    const names = findContracts(document.lines.filter((line) => !line.code).map((line) => line.text).join("\n")).environments;
    const rows = (names.length ? names : [blank(t("環境名", "environment name"))]).map((name) => `| ${name} | ${blank(t("確認内容", "what is checked"))} |`);
    section("environment", t("対象環境", "Environments"), [t("| 環境 | 確認内容 |", "| Environment | What is verified |"), "| --- | --- |", ...rows].join("\n"));
  }
  if (rules.has("out-of-scope-missing-for-contract-change")) section("out-of-scope", t("対象外", "Out of scope"), `- ${blank(t("変更しないAPI・ファイル・データ", "APIs, files, or data that must not change"))}`);
  if (findings.some((finding) => finding.ruleId === "signature-change-unstated" && finding.field === "compatibility" && finding.level === "blocker")) {
    section("compatibility", t("互換性", "Compatibility"), [
      `- ${t("シグネチャ変更", "Signature changes")}: ${blank(t("あり／なしと理由", "yes or no, with reason"))}`,
      `- ${t("既存の呼出し元", "Existing callers")}: ${blank(t("変更なしで動く必要があるか", "must they work unchanged"))}`,
    ].join("\n"));
  }
  for (const finding of findings.filter((item) => item.ruleId === "required-field-missing")) {
    additions.push({ field: finding.field, heading: finding.field, content: `## ${finding.field}\n\n${blank(finding.field)}\n` });
  }
  return additions;
}

export function composeDraft(body: string, additions: DraftAddition[]): string {
  if (!additions.length) return body;
  const separator = body === "" ? "" : body.endsWith("\n\n") ? "" : body.endsWith("\n") ? "\n" : "\n\n";
  return `${body}${separator}${additions.map((addition) => addition.content).join("\n")}`;
}
