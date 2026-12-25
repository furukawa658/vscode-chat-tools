import { items, parseDocument, sectionLines, type SectionKey } from "./parser";
import { buildAdditions, composeDraft } from "./rewrite";
import { acceptanceItems, evaluateRules, type Language } from "./rules";
import { DEFAULT_POLICY, inputSchema, POLICY_VERSION, type DraftAddition, type IssueReadinessInput, type IssueReadinessResult } from "./types";

export interface IssueReadinessAnalysis {
  result: IssueReadinessResult;
  additions: DraftAddition[];
}

export function analyzeIssue(input: IssueReadinessInput, source = ""): IssueReadinessAnalysis {
  const { title, body, policy: overrides } = inputSchema.parse(input);
  const policy = { ...DEFAULT_POLICY, ...overrides };
  const document = parseDocument(body);
  const language: Language = /[\u3040-\u30ff\u4e00-\u9fff]/.test(`${title}${body}`) ? "ja" : "en";
  const acceptance = acceptanceItems(document);
  const findings = evaluateRules({ title, body, source, document, policy, language }, acceptance);
  const additions = buildAdditions(document, findings, acceptance, language);
  const statements = (key: SectionKey) => items(sectionLines(document, key)).map((item) => item.statement);
  const secret = findings.some((finding) => finding.ruleId === "secret-like-content");

  return {
    result: {
      level: findings.some((finding) => finding.level === "blocker") ? "blocked" : findings.length ? "needs-human-review" : "ready",
      findings,
      acceptanceItems: acceptance,
      facts: statements("facts"),
      assumptions: statements("assumptions"),
      unknowns: statements("unknowns"),
      ...(additions.length && !secret ? { proposedDraft: composeDraft(body, additions) } : {}),
      policyVersion: POLICY_VERSION,
    },
    additions,
  };
}

export function formatFindings(result: IssueReadinessResult, limit = 20): string {
  const lines = result.findings.slice(0, limit)
    .map((finding) => `- [${finding.level}] ${finding.ruleId}: ${finding.message}${finding.question ? ` -> ${finding.question}` : ""}`);
  if (result.findings.length > limit) lines.push(`- ... ${result.findings.length - limit} more`);
  return lines.join("\n");
}
