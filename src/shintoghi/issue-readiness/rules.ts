import { environmentsIn, findContracts } from "./contracts";
import { hasContent, items, PLACEHOLDER, sectionLines, sectionOf, tableCells, type Item, type ParsedDocument } from "./parser";
import { RULE_IDS, type AcceptanceItem, type EvidenceKind, type FindingLevel, type ReadinessFinding, type RuleId, type IssueReadinessPolicy } from "./types";

export type Language = "ja" | "en";

export interface RuleContext {
  title: string;
  body: string;
  /** front matter を含む原文。認証情報の検査に使う */
  source: string;
  document: ParsedDocument;
  policy: Required<IssueReadinessPolicy>;
  language: Language;
}

const COMMAND = /`\s*(?:\$\s*)?(?:bun|npm|npx|pnpm|yarn|node|dotnet|cargo|pytest|python|go|make|gh|git|curl|pwsh|mvn|gradle|vitest|jest|tsc|eslint|playwright)\b[^`]*`/i;
const TEST = /テスト|検査|\btests?\b|\bspecs?\b/i;
const MANUAL = /目視|手動|手順(?:で|に沿って)確認|画面で確認|ログで確認|確認(?:方法)?\s*[:：]|検証\s*[:：]|スクリーンショット|\bmanual(?:ly)?\b|screenshot|(?:evidence|verify|verification)\s*:/i;
const NOT_REQUIRED = /確認不要|検証不要|not required/i;
const AMBIGUOUS = /適切に|適宜|うまく|正しく|きちんと|しっかり|必要に応じて|できるだけ|なるべく|問題なく|改善する|\b(?:properly|appropriately|correctly|as needed|where possible|works? well|improve[sd]?)\b/i;
const UNRESOLVED = /要確認|未確定|未定(?!義)|未決|検討中|要検討|要記入|\bTBD\b|\bTBC\b|\bTODO\b|[Tt]o be (?:filled|decided)/;
// 「未確定の伝票」のような業務用語もあるため、未決を表す書き方だけを強い印とする
const STRONG_UNRESOLVED = /要確認(?!フラグ|ステータス)|検討中|要検討|要記入|\bTBD\b|\bTBC\b|\bTODO\s*[:：]|[Tt]o be (?:filled|decided)|(?:は|が|[:：(（])\s*(?:未定|未確定|未決)(?=\s*(?:$|[。.、）)\]]|です|である|だ[。.]))/;
const NONE = /^(?:現時点(?:で(?:は)?)?[、,]?\s*|今のところ[、,]?\s*)?(?:(?:未確定|確認|未解決)(?:の)?事項は|特に)?\s*(?:なし|無し|ない|ありません|none(?: known| at (?:this time|present))?|no open questions|n\/a|-|_No response_)\s*(?:[（(][^（）()]{0,100}[）)])?[。.]?$/i;
const COMPATIBILITY = /互換|破壊的|呼出し?元|呼び出し元|既存の呼び?出し|シグネチャ|compatib|breaking|\bcallers?\b|signature/i;
const UNVERIFIED_CLAIM = /(?:(?:変更|影響)は?(?:不要|ない|ありません)|(?:変更|影響)は?なし(?![\p{L}\p{N}])|シグネチャ[^。]{0,12}不要|no (?:signature|breaking) changes?|no changes? (?:is |are )?(?:required|needed))/iu;
const SECRET = /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{30,}\b|\bgithub_pat_[A-Za-z0-9_]{40,}|\bAKIA[0-9A-Z]{16}\b|-----BEGIN [A-Z ]*PRIVATE KEY-----|\bsk-[A-Za-z0-9_-]{32,}|\bxox[abprs]-[A-Za-z0-9-]{10,}|(?:password|passwd|pwd|secret|api[_-]?key|access[_-]?token|client[_-]?secret)["']?\s*[:=]\s*["']?(?![<{$*（(]|[A-Za-z_]\w{0,64}\.[A-Za-z_])(?=[A-Za-z!@#%^&+\/=_.-]{0,64}\d)[A-Za-z0-9!@#%^&+\/=_.-]{8,}/i;
// これを超える組合せは表の完全一致だけで対応付ける（hook の時間切れを防ぐ）
const MAX_EVIDENCE_COMPARISONS = 500_000;

export function isPlaceholderOnly(text: string): boolean {
  return text.replace(PLACEHOLDER, "").trim() === "" && text.trim() !== "";
}

interface Verification {
  rows: Map<string, { text: string; cells?: string[] }[]>;
  lines: { text: string; cells?: string[] }[];
}

function evidenceFor(item: Item, verification: Verification): { kind: EvidenceKind; evidence: string; environments: string[] } {
  const statement = item.statement.replace(/\s+/g, " ").trim();
  const linked: string[] = [];
  const rowEnvironments: string[] = [];
  for (const { text, cells } of [...(verification.rows.get(statement) ?? []), ...verification.lines]) {
    if (!cells && !text.includes(statement)) continue;
    // 表は確認方法の列だけを根拠にする（環境列だけの記入は根拠にならない）
    const rest = cells ? cells[1] ?? "" : text.replace(statement, "");
    linked.push(rest.replace(PLACEHOLDER, "").trim());
    if (cells) rowEnvironments.push(...environmentsIn(cells.slice(1).join(" ")));
  }
  const candidates = [item.statement, ...item.details, ...linked].map((text) => text.replace(PLACEHOLDER, "").trim()).filter(Boolean);
  const environments = [...new Set([...environmentsIn(candidates.join("\n")), ...rowEnvironments])];
  const match = (pattern: RegExp) => candidates.find((text) => pattern.test(text));
  const command = match(COMMAND);
  if (command) return { kind: "command", evidence: COMMAND.exec(command)![0].replaceAll("`", ""), environments };
  const test = match(TEST);
  if (test) return { kind: "test", evidence: test, environments };
  const manual = match(MANUAL);
  if (manual) return { kind: "manual-check", evidence: manual, environments };
  const skipped = match(NOT_REQUIRED);
  if (skipped) return { kind: "not-required", evidence: skipped, environments };
  const verified = linked.find((text) => /[\p{L}\p{N}]{2}/u.test(text));
  return { kind: "manual-check", evidence: verified ?? "", environments };
}

export function acceptanceItems(document: ParsedDocument): AcceptanceItem[] {
  const criteria = items(sectionLines(document, "acceptance")).filter((item) => !isPlaceholderOnly(item.statement));
  const verification: Verification = { rows: new Map(), lines: [] };
  for (const line of sectionLines(document, "verification")) {
    const text = line.text.replace(/\s+/g, " ");
    const cells = tableCells(text);
    if (!cells) verification.lines.push({ text });
    else if (verification.rows.has(cells[0])) verification.rows.get(cells[0])!.push({ text, cells });
    else verification.rows.set(cells[0], [{ text, cells }]);
  }
  if (criteria.length * verification.lines.length > MAX_EVIDENCE_COMPARISONS) verification.lines = [];
  return criteria.map((item) => {
    const found = evidenceFor(item, verification);
    return { statement: item.statement, evidenceKind: found.kind, evidence: found.evidence, environments: found.environments };
  });
}

export function evaluateRules(context: RuleContext, acceptance: AcceptanceItem[]): ReadinessFinding[] {
  const { document, policy, language, title, body } = context;
  const t = (ja: string, en: string) => (language === "ja" ? ja : en);
  const raw: Omit<ReadinessFinding, "id">[] = [];
  const add = (ruleId: RuleId, level: FindingLevel, field: string, message: string, question?: string, repairSuggestion?: string) => {
    raw.push({ ruleId, level, field, message, ...(question ? { question } : {}), ...(repairSuggestion ? { repairSuggestion } : {}) });
  };

  const prose = document.lines.filter((line) => !line.code);
  const has = (key: Parameters<typeof hasContent>[1]) => hasContent(document, key);
  const preamble = prose.some((line) => !line.heading && !sectionOf(line) && line.text.replace(PLACEHOLDER, "").trim().length >= 10);

  if (!title.trim()) add("title-missing", "blocker", "title", t("タイトルがありません。", "The title is missing."), t("何を変えるIssueですか。", "What does this issue change?"));
  if (!has("outcome") && !has("expected") && !preamble) {
    add("outcome-missing", "blocker", "outcome", t("目的・背景がありません。", "The purpose or background is missing."), t("この変更で誰の何を解決しますか。", "Whose problem does this change solve?"), t("「目的」の節を追加する。", "Add a Purpose section."));
  }
  if (!has("current")) {
    add("current-state-missing", "warning", "current-state", t("現状の記載がありません。", "The current behavior is not described."), t("現在はどのように動いていますか。", "How does it behave today?"), t("「現状」の節を追加する。", "Add a Current behavior section."));
  }
  const expectedInOutcome = [...sectionLines(document, "outcome")].some((line) => /ようにする|できるようにする|\bshould\b|so that/i.test(line.text));
  if (!has("expected") && !expectedInOutcome) {
    add("expected-state-missing", "warning", "expected-state", t("期待する状態の記載がありません。", "The expected behavior is not described."), t("変更後はどう動くべきですか。", "How should it behave after the change?"), t("「期待する状態」の節を追加する。", "Add an Expected behavior section."));
  }

  if (acceptance.length < policy.minimumAcceptanceItems) {
    add("acceptance-missing", "blocker", "acceptance", t(`完了条件が${policy.minimumAcceptanceItems}件未満です。`, `Fewer than ${policy.minimumAcceptanceItems} acceptance criteria.`), t("何が観測できれば完了ですか。", "What must be observable for this to be done?"), t("「完了条件」の節にチェックリストを追加する。", "Add an Acceptance criteria checklist."));
  }
  for (const item of acceptance) {
    if (!item.evidence) {
      add("acceptance-evidence-missing", policy.requireEvidencePerAcceptance ? "blocker" : "warning", "acceptance-evidence",
        t(`完了条件の確認方法がありません: ${item.statement}`, `No verification method for: ${item.statement}`),
        t("どのコマンド、テスト、手動操作で確認しますか。", "Which command, test, or manual check verifies it?"),
        t("「確認方法」の節に条件と確認手段を対応付ける。", "Map the criterion to a check in a Verification section."));
    }
  }
  if (policy.requireScope && !has("scope")) {
    add("scope-missing", "blocker", "scope", t("対象範囲がありません。", "The scope is missing."), t("どの画面、機能、ファイルを変更してよいですか。", "Which screens, features, or files may change?"), t("「対象範囲」の節を追加する。", "Add a Scope section."));
  }

  // 確認手段に書かれたテストファイルやコマンドは、変更する契約とみなさない
  const contracts = findContracts(prose
    .filter((line) => sectionOf(line) !== "verification")
    .map((line) => line.text.replace(new RegExp(COMMAND.source, "gi"), ""))
    .join("\n"));
  const environmentTable = prose.some((line) => tableCells(line.text)?.some((cell) => /環境|environment|provider|プロバイダー/i.test(cell)));
  if (policy.requireEnvironmentMatrix && !has("environment") && !environmentTable) {
    const names = contracts.environments.join(", ");
    add("environment-missing", contracts.environments.length ? "blocker" : "warning", "environment",
      names ? t(`環境ごとの扱いが整理されていません（本文に登場: ${names}）。`, `Behavior per environment is not listed (mentioned: ${names}).`) : t("対象環境の記載がありません。", "The target environment is not stated."),
      t("どの環境・プロバイダーで、それぞれ何を確認しますか。", "Which environments or providers are verified, and what is checked in each?"),
      t("「対象環境」の節に環境と確認内容の表を追加する。", "Add an Environments table."));
  }
  if (policy.requireOutOfScopeWhenContractChanges && contracts.categories.length && !has("outOfScope")) {
    add("out-of-scope-missing-for-contract-change", "blocker", "out-of-scope",
      t("契約に触れる変更ですが、対象外の記載がありません。", "The change touches a contract but lists nothing out of scope."),
      t("変更してはいけないAPI、ファイル、データは何ですか。", "Which APIs, files, or data must not change?"),
      t("「対象外」の節を追加する。", "Add an Out of scope section."));
  }

  const unknownItems = items(sectionLines(document, "unknowns")).filter((item) => !NONE.test(item.statement.replace(/\s+/g, " ")) && !isPlaceholderOnly(item.statement));
  const unresolved = prose.filter((line) => !line.heading && (sectionOf(line) === "unknowns" ? false : UNRESOLVED.test(line.text)))
    .map((line) => line.text.trim())
    .filter((line) => !/(?:要確認|未確定)(?:事項)?\s*(?:[:：は]\s*)?(?:なし|無し|ありません)/.test(line));
  const known = new Set(unknownItems.map((item) => item.statement));
  for (const statement of [...known, ...unresolved]) {
    const explicit = known.has(statement) || STRONG_UNRESOLVED.test(statement);
    add("unresolved-unknown", explicit && policy.unresolvedUnknownsBlock ? "blocker" : "question", "unknowns",
      t(`未解決の事項があります: ${statement}`, `Unresolved item: ${statement}`),
      t("誰がいつ決めますか。決まるまで着手できる範囲はありますか。", "Who decides this and when? Can any part start before then?"));
  }

  if (contracts.categories.length) {
    const statesCompatibility = has("compatibility") || prose.some((line) => !line.heading && COMPATIBILITY.test(line.text.replace(PLACEHOLDER, "")));
    const unverified = prose.find((line) => !line.heading && UNVERIFIED_CLAIM.test(line.text) && !COMMAND.test(line.text) && !TEST.test(line.text));
    const terms = contracts.terms.join(", ");
    if (unverified) {
      add("signature-change-unstated", "question", "compatibility",
        t(`確認方法のない「変更不要」の断定があります: ${unverified.text.trim()}`, `Unverified "no change" claim: ${unverified.text.trim()}`),
        t("呼出し元をどの検索・ビルド・テストで確認しましたか。", "Which search, build, or test confirmed the callers?"));
    } else if (!statesCompatibility) {
      const internalOnly = contracts.categories.every((category) => category === "http" || category === "generated");
      add("signature-change-unstated", internalOnly ? "question" : "blocker", "compatibility",
        t(`コード・データの契約に触れますが、互換性の判断がありません${terms ? `（${terms}）` : ""}。`, `The change touches code or data contracts without a compatibility decision${terms ? ` (${terms})` : ""}.`),
        t("公開・内部のシグネチャは変わりますか。既存の呼出し元は変更なしで動く必要がありますか。", "Do public or internal signatures change? Must existing callers work unchanged?"),
        t("「互換性」の節に判断を書く。", "State the decision in a Compatibility section."));
      if (contracts.categories.includes("database")) {
        add("signature-change-unstated", "question", "data-types", t("データ型・精度・変換の扱いが未記載です。", "Data type, precision, and conversion handling is not stated."),
          t("型や精度の変換は、どのDB・プロバイダーでも同じ値になりますか。", "Do type and precision conversions yield the same values on every provider?"));
      }
      if (contracts.categories.includes("http")) {
        add("signature-change-unstated", "question", "http-contract", t("HTTP契約の変化が未記載です。", "HTTP contract changes are not stated."),
          t("ステータスコード、ヘッダー、本文の形は変わりますか。", "Do status codes, headers, or payload shapes change?"));
      }
    }
  }

  for (const item of acceptance) {
    if (AMBIGUOUS.test(item.statement)) {
      add("ambiguous-acceptance", "warning", "acceptance", t(`判定基準が曖昧な完了条件です: ${item.statement}`, `Ambiguous acceptance criterion: ${item.statement}`),
        t("どの値や状態になれば合格ですか。", "Which value or state counts as passing?"));
    }
  }
  if (SECRET.test(`${title}\n${body}`) || SECRET.test(context.source)) {
    add("secret-like-content", "blocker", "body", t("認証情報らしい文字列が含まれています。値を削除し、必要なら失効させてください。", "The draft contains a credential-like string. Remove it and rotate the credential if needed."));
  }
  for (const field of policy.requiredFields) {
    const wanted = field.toLowerCase();
    let pending = false;
    let present = false;
    for (const line of document.lines) {
      if (line.heading) pending = line.text.toLowerCase().includes(wanted);
      else if (pending && line.text.replace(PLACEHOLDER, "").trim()) present = true;
    }
    if (!present) add("required-field-missing", "blocker", field, t(`必須項目がありません: ${field}`, `Required field is missing: ${field}`), undefined, t(`「${field}」の節を追加する。`, `Add a "${field}" section.`));
  }

  const ignored = new Set(policy.ignoredRules);
  // 所見は hook 経由でエージェントへ渡るため、認証情報らしい値を伏せる
  const redact = (text: string) => text.replace(new RegExp(SECRET.source, "gi"), "[redacted]");
  const counts = new Map<RuleId, number>();
  return raw
    .filter((finding) => !ignored.has(finding.ruleId))
    .sort((left, right) => RULE_IDS.indexOf(left.ruleId) - RULE_IDS.indexOf(right.ruleId))
    .map((finding) => {
      const count = (counts.get(finding.ruleId) ?? 0) + 1;
      counts.set(finding.ruleId, count);
      return { id: `${finding.ruleId}:${count}`, ...finding, message: redact(finding.message) };
    });
}
