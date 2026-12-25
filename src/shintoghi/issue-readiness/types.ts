import { z } from "zod";

export const POLICY_VERSION = "1";
export const MAX_BODY_BYTES = 2 * 1024 * 1024;

export const RULE_IDS = [
  "title-missing",
  "outcome-missing",
  "current-state-missing",
  "expected-state-missing",
  "acceptance-missing",
  "acceptance-evidence-missing",
  "scope-missing",
  "environment-missing",
  "out-of-scope-missing-for-contract-change",
  "unresolved-unknown",
  "signature-change-unstated",
  "ambiguous-acceptance",
  "secret-like-content",
  "required-field-missing",
] as const;

export type RuleId = (typeof RULE_IDS)[number];

// secret-like-content は抑止できない
const IGNORABLE_RULES = RULE_IDS.filter((id) => id !== "secret-like-content") as [RuleId, ...RuleId[]];

export const policySchema = z.strictObject({
  enabled: z.boolean(),
  minimumAcceptanceItems: z.number().int().min(0).max(100),
  requireEvidencePerAcceptance: z.boolean(),
  requireEnvironmentMatrix: z.boolean(),
  requireScope: z.boolean(),
  requireOutOfScopeWhenContractChanges: z.boolean(),
  unresolvedUnknownsBlock: z.boolean(),
  requiredFields: z.array(z.string().min(1).max(100)).max(30),
  ignoredRules: z.array(z.enum(IGNORABLE_RULES)).max(IGNORABLE_RULES.length),
}).partial();

export type IssueReadinessPolicy = z.infer<typeof policySchema>;

export const DEFAULT_POLICY: Required<IssueReadinessPolicy> = {
  enabled: true,
  minimumAcceptanceItems: 1,
  requireEvidencePerAcceptance: true,
  requireEnvironmentMatrix: true,
  requireScope: true,
  requireOutOfScopeWhenContractChanges: true,
  unresolvedUnknownsBlock: true,
  requiredFields: [],
  ignoredRules: [],
};

export const inputSchema = z.strictObject({
  title: z.string().max(1_000),
  body: z.string().refine((value) => Buffer.byteLength(value, "utf8") <= MAX_BODY_BYTES, "Issue body exceeds the 2 MB limit."),
  repositoryPath: z.string().max(4_096),
  templateId: z.string().max(200).optional(),
  policy: policySchema.optional(),
});

export type IssueReadinessInput = z.infer<typeof inputSchema>;

export const findingSchema = z.strictObject({
  id: z.string(),
  level: z.enum(["blocker", "warning", "question"]),
  ruleId: z.enum(RULE_IDS),
  field: z.string(),
  message: z.string(),
  question: z.string().optional(),
  repairSuggestion: z.string().optional(),
});

export type ReadinessFinding = z.infer<typeof findingSchema>;
export type FindingLevel = ReadinessFinding["level"];

export const acceptanceItemSchema = z.strictObject({
  statement: z.string(),
  evidenceKind: z.enum(["command", "test", "manual-check", "not-required"]),
  // 空文字は確認方法が記載されていないことを表す
  evidence: z.string(),
  environments: z.array(z.string()),
});

export type AcceptanceItem = z.infer<typeof acceptanceItemSchema>;
export type EvidenceKind = AcceptanceItem["evidenceKind"];

export const resultSchema = z.strictObject({
  level: z.enum(["ready", "needs-human-review", "blocked"]),
  findings: z.array(findingSchema),
  acceptanceItems: z.array(acceptanceItemSchema),
  facts: z.array(z.string()),
  assumptions: z.array(z.string()),
  unknowns: z.array(z.string()),
  proposedDraft: z.string().optional(),
  policyVersion: z.string(),
});

export type IssueReadinessResult = z.infer<typeof resultSchema>;
export type ReadinessLevel = IssueReadinessResult["level"];

export interface DraftAddition {
  field: string;
  heading: string;
  content: string;
}
