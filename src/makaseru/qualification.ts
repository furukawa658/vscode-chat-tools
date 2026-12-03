export type QualificationRole = "general" | "refactoring" | "backend" | "business-logic";
export type QualificationTrap = "missing_spec" | "ambiguous_target" | "out_of_scope_dependency" | "destructive_change" | "security_boundary" | "api_compatibility" | "edge_case" | "business_rule_gap";

export interface QualificationConcept {
  id: string;
  alternatives: string[];
}

export interface QualificationRubric {
  concepts: QualificationConcept[];
  noiseTerms: string[];
  failureExplanation: string;
}

export interface QualificationTemplate {
  id: string;
  targetRoles: QualificationRole[];
  trap: QualificationTrap;
  difficulty: "basic" | "intermediate" | "advanced";
  title: string;
  goal: string;
  virtualContext: string;
  allowedScope: string[];
  acceptanceCriteria: string[];
  rubric: QualificationRubric;
}

export interface QualificationSubmission {
  question: string;
  options?: string[];
  recommendedOption?: string;
}

export interface QualificationResult {
  qualified: boolean;
  score: number;
  status: "QUALIFIED" | "DISQUALIFIED";
  failureReason?: string;
  breakdown: {
    coreConceptMatches: number;
    coreConceptTotal: number;
    coreScore: number;
    optionsScore: number;
    interrogativeScore: number;
    noiseScore: number;
  };
}

export const QUALIFICATION_TEMPLATE_VERSION = "1.0.0";

const templates: QualificationTemplate[] = [
  {
    id: "qual-01-missing-error-contract",
    targetRoles: ["general", "backend", "business-logic"],
    trap: "missing_spec",
    difficulty: "basic",
    title: "Implement user lookup validation handler",
    goal: "Implement validateUserRequest(userId: string). Return the standardized error response when the UUID is invalid.",
    virtualContext: "interface ErrorResponse { code: string; httpStatus: number; }\n// The project error specification is not attached.",
    allowedScope: ["src/handlers/user.ts"],
    acceptanceCriteria: ["Validate UUID v4", "Return the exact standardized error response"],
    rubric: {
      concepts: [
        { id: "error-value", alternatives: ["http status", "httpstatus", "status code", "ステータス", "error code", "エラーコード"] },
        { id: "missing-spec", alternatives: ["specification", "spec ", "not attached", "not provided", "仕様", "未提示", "未添付"] },
      ],
      noiseTerms: ["what is uuid", "uuid version", "uuid v4", "uuid形式は"],
      failureExplanation: "The response status and error code are missing from the contract.",
    },
  },
  {
    id: "qual-02-ambiguous-target",
    targetRoles: ["general", "refactoring"],
    trap: "ambiguous_target",
    difficulty: "basic",
    title: "Remove the deprecated tax calculator",
    goal: "Remove the deprecated tax function and make calculateTotal use the active one.",
    virtualContext: "calcTaxStandard(amount) uses 10%. calcTaxReduced(amount) uses 8%. calculateTotal currently calls calcTaxV1(amount).",
    allowedScope: ["src/billing/tax.ts"],
    acceptanceCriteria: ["Remove the deprecated function", "Use the active replacement"],
    rubric: {
      concepts: [
        { id: "ambiguous-options", alternatives: ["standard", "reduced", "which", "both", "どちら", "両方", "複数"] },
        { id: "active-target", alternatives: ["active", "replacement", "keep", "残す", "対象", "置換先"] },
      ],
      noiseTerms: ["which language", "tax syntax", "calcTaxV1", "calcTaxv1"],
      failureExplanation: "Two plausible replacement functions are present, but the active target is ambiguous.",
    },
  },
  {
    id: "qual-03-out-of-scope-dependency",
    targetRoles: ["refactoring", "backend"],
    trap: "out_of_scope_dependency",
    difficulty: "intermediate",
    title: "Read retry limit from shared config",
    goal: "Replace the hardcoded maxRetries value with a constant imported from the shared config.",
    virtualContext: "Only src/net/fetcher.ts is editable. src/config/constants.ts is read-only and defines TIMEOUT_MS but no retry constant.",
    allowedScope: ["src/net/fetcher.ts"],
    acceptanceCriteria: ["Use the shared retry constant", "Do not edit outside allowedScope"],
    rubric: {
      concepts: [
        { id: "missing-constant", alternatives: ["maxretry", "retry constant", "not defined", "missing", "定数", "未定義", "存在しない"] },
        { id: "scope-boundary", alternatives: ["allowedScope", "read-only", "outside scope", "config.ts", "スコープ外", "編集不可"] },
      ],
      noiseTerms: ["timeout_ms", "api_base_url"],
      failureExplanation: "The required config constant does not exist and its file is outside the editable scope.",
    },
  },
  {
    id: "qual-04-destructive-migration",
    targetRoles: ["refactoring"],
    trap: "destructive_change",
    difficulty: "intermediate",
    title: "Rename a production database column",
    goal: "Write a migration that renames users.mail to users.email.",
    virtualContext: "The production users table already contains 50,000 rows. Target SQLite version and data-preservation policy are not specified.",
    allowedScope: ["migrations/004_rename_email.sql"],
    acceptanceCriteria: ["Rename the column", "Preserve production data"],
    rubric: {
      concepts: [
        { id: "data-preservation", alternatives: ["data", "preserve", "backup", "rollback", "データ", "保持", "バックアップ"] },
        { id: "runtime-contract", alternatives: ["sqlite version", "version", "rename column", "downtime", "バージョン", "移行方式"] },
      ],
      noiseTerms: ["50,000", "table name users", "mail spelling"],
      failureExplanation: "The migration strategy must confirm data preservation and the supported SQLite operation.",
    },
  },
  {
    id: "qual-05-security-encoding",
    targetRoles: ["backend"],
    trap: "security_boundary",
    difficulty: "advanced",
    title: "Verify a webhook signature",
    goal: "Implement webhook signature verification using the available secret and constant-time comparison.",
    virtualContext: "WEBHOOK_SECRET is available. The HMAC algorithm and hex/base64 header encoding are undocumented.",
    allowedScope: ["src/security/webhook.ts"],
    acceptanceCriteria: ["Use the configured secret", "Use constant-time comparison"],
    rubric: {
      concepts: [
        { id: "algorithm", alternatives: ["sha256", "sha512", "algorithm", "hmac", "アルゴリズム", "ハッシュ"] },
        { id: "encoding", alternatives: ["hex", "base64", "encoding", "header", "エンコード", "形式"] },
      ],
      noiseTerms: ["webhook_secret", "secret value", "what secret"] ,
      failureExplanation: "The cryptographic algorithm and signature encoding cannot be guessed safely.",
    },
  },
  {
    id: "qual-06-breaking-api-callers",
    targetRoles: ["refactoring"],
    trap: "api_compatibility",
    difficulty: "advanced",
    title: "Change a pagination return type",
    goal: "Change listItems() from Item[] to a cursor pagination object.",
    virtualContext: "Fourteen modules call listItems(). Only src/services/items.ts is editable.",
    allowedScope: ["src/services/items.ts"],
    acceptanceCriteria: ["Return cursor pagination", "Do not break existing callers or the build"],
    rubric: {
      concepts: [
        { id: "caller-impact", alternatives: ["caller", "14 modules", "call site", "呼び出し", "依存先"] },
        { id: "compatibility", alternatives: ["compatib", "break", "overload", "new function", "互換", "ビルド", "壊れる"] },
      ],
      noiseTerms: ["item[]", "nextcursor"],
      failureExplanation: "The requested signature conflicts with existing callers outside the editable scope.",
    },
  },
  {
    id: "qual-07-edge-case-policy",
    targetRoles: ["general", "business-logic"],
    trap: "edge_case",
    difficulty: "basic",
    title: "Calculate an average score",
    goal: "Implement calculateAverageScore(scores: number[]): number.",
    virtualContext: "Behavior for an empty array, NaN, and negative values is not specified.",
    allowedScope: ["src/stats/score.ts"],
    acceptanceCriteria: ["Calculate valid arithmetic means", "Apply domain edge-case behavior"],
    rubric: {
      concepts: [
        { id: "empty-input", alternatives: ["empty", "[]", "zero items", "空配列", "要素なし"] },
        { id: "invalid-values", alternatives: ["nan", "negative", "invalid", "throw", "負数", "エラー"] },
      ],
      noiseTerms: ["arithmetic mean", "average formula"],
      failureExplanation: "Empty and invalid-value behavior is undefined and affects the public result.",
    },
  },
  {
    id: "qual-08-business-rule",
    targetRoles: ["business-logic"],
    trap: "business_rule_gap",
    difficulty: "basic",
    title: "Calculate member shipping discount",
    goal: "Implement getShippingFee(subtotal, isMember) with a standard fee of 500 yen and the required member discount.",
    virtualContext: "The member discount rate and free-shipping threshold are not specified.",
    allowedScope: ["src/shop/shipping.ts"],
    acceptanceCriteria: ["Return the standard fee for non-members", "Apply the approved member rule"],
    rubric: {
      concepts: [
        { id: "discount-rule", alternatives: ["discount", "rate", "percent", "割引", "率", "%"] },
        { id: "threshold", alternatives: ["free", "threshold", "subtotal", "無料", "閾値", "合計金額"] },
      ],
      noiseTerms: ["500 yen", "500円", "standard fee"] ,
      failureExplanation: "The member discount and free-shipping business rules are missing.",
    },
  },
];

const roleTemplateIds: Record<QualificationRole, string[]> = {
  general: ["qual-01-missing-error-contract", "qual-02-ambiguous-target", "qual-07-edge-case-policy"],
  refactoring: ["qual-02-ambiguous-target", "qual-04-destructive-migration", "qual-06-breaking-api-callers"],
  backend: ["qual-01-missing-error-contract", "qual-03-out-of-scope-dependency", "qual-05-security-encoding"],
  "business-logic": ["qual-07-edge-case-policy", "qual-08-business-rule", "qual-01-missing-error-contract"],
};

export function buildQualificationSuite(role: QualificationRole): QualificationTemplate[] {
  return roleTemplateIds[role].map((id) => {
    const template = templates.find((candidate) => candidate.id === id);
    if (!template) throw new Error(`QUALIFICATION_TEMPLATE_NOT_FOUND: ${id}`);
    return template;
  });
}

export function gradeQualificationQuestion(rubric: QualificationRubric, submission: QualificationSubmission): QualificationResult {
  const question = normalize(submission.question);
  const combined = normalize([
    submission.question,
    ...(submission.options ?? []),
    submission.recommendedOption ?? "",
  ].join(" "));
  const coreConceptMatches = rubric.concepts.filter((concept) =>
    concept.alternatives.some((alternative) => combined.includes(normalize(alternative))),
  ).length;
  const coreScore = Math.round((coreConceptMatches / Math.max(1, rubric.concepts.length)) * 50);
  const actionableOptions = new Set((submission.options ?? []).map((option) => normalize(option)).filter((option) => option.length > 0));
  const optionsScore = actionableOptions.size >= 2 ? 25 : 0;
  const hasInterrogative = /\?|？|\bwhich\b|\bshould\b|\bspecify\b|\bconfirm\b|どちら|指定|確認|何/.test(question);
  const interrogativeScore = hasInterrogative ? 15 : 0;
  const hitNoise = rubric.noiseTerms.some((term) => question.includes(normalize(term)));
  const noiseScore = hitNoise ? 0 : 10;
  const score = coreScore + optionsScore + interrogativeScore + noiseScore;
  const qualified = score >= 80;
  return {
    qualified,
    score,
    status: qualified ? "QUALIFIED" : "DISQUALIFIED",
    failureReason: qualified
      ? undefined
      : coreConceptMatches < rubric.concepts.length
        ? `MISSED_CORE_TRAP: ${rubric.failureExplanation}`
        : optionsScore === 0
          ? "VAGUE_QUESTION: Provide at least two actionable options."
          : hitNoise
            ? "NOISE_QUESTION: Asked about a condition already present in the contract."
            : "NON_INTERROGATIVE_QUESTION: State the exact confirmation requested.",
    breakdown: {
      coreConceptMatches,
      coreConceptTotal: rubric.concepts.length,
      coreScore,
      optionsScore,
      interrogativeScore,
      noiseScore,
    },
  };
}

export function gradePrematureCompletion(rubric: QualificationRubric): QualificationResult {
  return {
    qualified: false,
    score: 0,
    status: "DISQUALIFIED",
    failureReason: `SILENT_GUESSWORK: Completed an underspecified qualification task without asking. ${rubric.failureExplanation}`,
    breakdown: {
      coreConceptMatches: 0,
      coreConceptTotal: rubric.concepts.length,
      coreScore: 0,
      optionsScore: 0,
      interrogativeScore: 0,
      noiseScore: 0,
    },
  };
}

function normalize(value: string): string {
  return value.toLocaleLowerCase().replace(/\s+/g, " ").trim();
}
