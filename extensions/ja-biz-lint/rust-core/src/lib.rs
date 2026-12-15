#![allow(clippy::collapsible_if, clippy::derivable_impls, clippy::too_many_arguments)]

use lindera::dictionary::load_dictionary;
use lindera::mode::Mode;
use lindera::segmenter::Segmenter;
use schemars::JsonSchema;
use serde::{Deserialize, Serialize};
use std::borrow::Cow;
use std::collections::{HashMap, HashSet};
use std::sync::OnceLock;

mod corpus;
mod gate;
mod integration;
mod presentation;
mod storyline;

pub use corpus::{lint_corpus_documents, CorpusDocument, CorpusTerm};
pub use integration::{validate_slide_run, SlideArtifactInput, SlideFindingInput, SlideGateInput, SlideLayer, SlideProducer, SlideReportInput, SlideRunInput};
pub use presentation::{analyze_pptx_bytes, extract_pptx_text, pptx_storyline_design};
pub use storyline::{evaluate_storyline_formula, lint_storyline_text};

#[derive(Debug, Serialize, Clone, Copy, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum LintStatus {
    Pass,
    Reject,
}

#[derive(Debug, Serialize, Clone, PartialEq, Eq)]
pub struct AllowedTerm {
    pub term: String,
    pub rule: String,
    pub reason: String,
}

#[derive(Debug, Serialize)]
pub struct LintReport {
    pub status: LintStatus,
    pub blocking: Vec<Diagnostic>,
    pub advisory: Vec<Diagnostic>,
    pub allowed_terms: Vec<AllowedTerm>,
    pub score: u8,
    pub summary: MetricsSummary,
    pub vocabulary_loaded: bool,
    pub limitations: Vec<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub diff: Option<LintDiff>,
}

#[derive(Debug, Serialize, Deserialize, Clone, PartialEq, Eq)]
pub struct LintDiffEntry {
    pub rule_id: String,
    pub severity: String,
    pub line: usize,
    pub column: usize,
    pub excerpt: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub location: Option<DocumentLocation>,
}

#[derive(Debug, Serialize, Clone, PartialEq, Eq, Default)]
pub struct LintDiff {
    pub resolved: Vec<LintDiffEntry>,
    pub new: Vec<LintDiffEntry>,
    pub persisting: Vec<LintDiffEntry>,
}

#[derive(Debug, Deserialize)]
struct BaselineLintReport {
    blocking: Vec<LintDiffEntry>,
    advisory: Vec<LintDiffEntry>,
}

#[derive(Debug, Serialize, Deserialize, Clone, PartialEq, Eq)]
pub struct DocumentLocation {
    pub slide: usize,
    pub container: String,
    pub part: String,
    pub paragraph: usize,
}

impl DocumentLocation {
    pub fn source_key(&self) -> String {
        format!("{}#paragraph={}", self.part, self.paragraph)
    }
}

#[derive(Debug, Serialize, Default)]
pub struct MetricsSummary {
    pub total_sentences: usize,
    pub total_tokens: usize,
    pub avg_sentence_chars: f64,
    pub sentence_length_cv: f64,
    pub formal_noun_ratio: f64,
    pub ending_entropy: f64,
    pub sahen_noun_ratio: f64,
    pub yules_k: f64,
    pub passive_ratio: f64,
}

#[derive(Debug, Clone, Copy, Deserialize, JsonSchema, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum LintProfile {
    Business,
    Technical,
    Casual,
    Proposal,
    Plan,
    Approval,
    Report,
    Presentation,
    Minutes,
    Guide,
    Manual,
    Memo,
    Email,
}

impl Default for LintProfile {
    fn default() -> Self {
        Self::Business
    }
}

#[derive(Debug, Clone, Copy)]
struct ProfileThresholds {
    max_sentence_chars: usize,
    katakana_count_limit: usize,
    katakana_ratio_limit: f64,
    max_commas: usize,
}

impl LintProfile {
    fn thresholds(self) -> ProfileThresholds {
        match self {
            Self::Business => ProfileThresholds {
                max_sentence_chars: 80,
                katakana_count_limit: 3,
                katakana_ratio_limit: 0.25,
                max_commas: 3,
            },
            Self::Technical => ProfileThresholds {
                max_sentence_chars: 100,
                katakana_count_limit: 5,
                katakana_ratio_limit: 0.45,
                max_commas: 4,
            },
            Self::Casual => ProfileThresholds {
                max_sentence_chars: 90,
                katakana_count_limit: 4,
                katakana_ratio_limit: 0.35,
                max_commas: 4,
            },
            Self::Proposal | Self::Plan | Self::Approval | Self::Report | Self::Memo => ProfileThresholds {
                max_sentence_chars: 100,
                katakana_count_limit: 4,
                katakana_ratio_limit: 0.35,
                max_commas: 4,
            },
            Self::Minutes => ProfileThresholds {
                max_sentence_chars: 90,
                katakana_count_limit: 4,
                katakana_ratio_limit: 0.35,
                max_commas: 4,
            },
            Self::Guide | Self::Manual => ProfileThresholds {
                max_sentence_chars: 100,
                katakana_count_limit: 5,
                katakana_ratio_limit: 0.4,
                max_commas: 4,
            },
            Self::Presentation => ProfileThresholds {
                max_sentence_chars: 60,
                katakana_count_limit: 4,
                katakana_ratio_limit: 0.35,
                max_commas: 3,
            },
            Self::Email => ProfileThresholds {
                max_sentence_chars: 80,
                katakana_count_limit: 4,
                katakana_ratio_limit: 0.35,
                max_commas: 3,
            },
        }
    }
}

#[derive(Debug, Clone, Default, Deserialize)]
pub struct Allowance {
    pub term: String,
    pub reason: String,
    pub path: Option<String>,
    pub original: Option<String>,
    pub source_sha256: Option<String>,
}

#[derive(Debug, Clone, Default, Deserialize)]
pub struct LintOptions {
    #[serde(default)]
    pub profile: LintProfile,
    #[serde(default)]
    pub disabled_rules: HashSet<String>,
    #[serde(default)]
    pub custom_dictionary: HashSet<String>,
    #[serde(default)]
    pub allow: Vec<Allowance>,
    #[serde(default)]
    pub original: Option<String>,
    #[serde(default)]
    pub vocabulary_path: Option<String>,
    #[serde(default)]
    pub vocabulary_preset: Option<String>,
    #[serde(default)]
    pub source_sha256: Option<String>,
    #[serde(default)]
    pub source_path: Option<String>,
    #[serde(default)]
    pub source_locations: HashMap<usize, String>,
}

#[derive(Debug, Serialize, Clone)]
pub struct TextFix {
    pub line: usize,
    pub start_column: usize,
    pub end_column: usize,
    pub replacement: String,
    pub label: String,
}

#[derive(Debug, Serialize, Clone)]
pub struct Diagnostic {
    pub rule_id: String,
    pub code: String,
    pub do_not_fix_when: String,
    pub severity: String,
    pub line: usize,
    pub column: usize,
    pub length: usize,
    pub message: String,
    pub suggestion: String,
    pub excerpt: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub fix: Option<TextFix>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub location: Option<DocumentLocation>,
}

#[derive(Debug)]
struct Sentence {
    line: usize,
    column: usize,
    raw_line: String,
    text: String,
    char_len: usize,
    tokens: Vec<TokenInfo>,
    ending: String,
    ignored_all: bool,
    ignored_rules: HashSet<String>,
}

#[derive(Debug)]
struct TokenInfo {
    surface: String,
    pos1: String,
    pos2: String,
    base: String,
}

enum IgnoreDirective {
    DisableAll,
    DisableRules(HashSet<String>),
    Enable,
    DisableNextLineAll,
    DisableNextLineRules(HashSet<String>),
}

static SEGMENTER: OnceLock<Result<Segmenter, String>> = OnceLock::new();

fn shared_segmenter() -> Result<&'static Segmenter, String> {
    let result = SEGMENTER.get_or_init(|| {
        let dictionary = load_dictionary("embedded://ipadic").map_err(|error| error.to_string())?;
        Ok(Segmenter::new(Mode::Normal, dictionary, None))
    });
    result.as_ref().map_err(|error| error.clone())
}

pub fn vocabulary_counts(path: &str) -> Option<(usize, usize, usize)> {
    let markdown = std::fs::read_to_string(path).ok()?;
    let vocabulary = gate::vocabulary::parse(&markdown)?;
    Some((vocabulary.banned.len(), vocabulary.caution.len(), vocabulary.big_words.len()))
}

pub fn autofix_bold(source: &str) -> (String, usize) {
    gate::bold::autofix(source)
}

#[derive(Clone, Copy)]
struct ProfileSection {
    label: &'static str,
    markers: &'static [&'static str],
}

const PROFILE_EVIDENCE_MARKERS: &[&str] = &["根拠", "出典", "調査", "実績", "データ", "見積", "前提"];
const PROPOSAL_SECTIONS: &[ProfileSection] = &[
    ProfileSection { label: "目的", markers: &["目的"] },
    ProfileSection { label: "課題", markers: &["課題", "現状"] },
    ProfileSection { label: "提案", markers: &["提案", "方針", "打ち手"] },
    ProfileSection { label: "効果", markers: &["効果", "費用", "予算"] },
];
const PLAN_SECTIONS: &[ProfileSection] = &[
    ProfileSection { label: "目的", markers: &["目的"] },
    ProfileSection { label: "現状・課題", markers: &["課題", "現状"] },
    ProfileSection { label: "工程", markers: &["工程", "スケジュール", "日程"] },
    ProfileSection { label: "体制", markers: &["体制", "担当"] },
    ProfileSection { label: "リスク", markers: &["リスク"] },
];
const APPROVAL_SECTIONS: &[ProfileSection] = &[
    ProfileSection { label: "判断事項", markers: &["判断", "承認"] },
    ProfileSection { label: "費用", markers: &["金額", "費用", "予算"] },
    ProfileSection { label: "期限", markers: &["期限", "期日"] },
    ProfileSection { label: "リスク", markers: &["リスク", "条件"] },
];
const REPORT_SECTIONS: &[ProfileSection] = &[
    ProfileSection { label: "概要", markers: &["概要", "要約", "結論"] },
    ProfileSection { label: "結果", markers: &["結果", "事実", "実績"] },
    ProfileSection { label: "課題", markers: &["課題"] },
    ProfileSection { label: "次の対応", markers: &["次の", "対応", "次回"] },
];
const PRESENTATION_SECTIONS: &[ProfileSection] = &[
    ProfileSection { label: "結論", markers: &["結論", "主張", "提案", "判断", "お願い"] },
];
const MINUTES_SECTIONS: &[ProfileSection] = &[
    ProfileSection { label: "会議情報", markers: &["日時", "開催", "会議名"] },
    ProfileSection { label: "議題", markers: &["議題", "討議", "議論"] },
    ProfileSection { label: "決定事項", markers: &["決定", "合意", "方針"] },
    ProfileSection { label: "担当と期限", markers: &["担当", "期限", "期日"] },
];
const GUIDE_SECTIONS: &[ProfileSection] = &[
    ProfileSection { label: "目的", markers: &["目的", "できること"] },
    ProfileSection { label: "手順", markers: &["手順", "方法", "設定する"] },
    ProfileSection { label: "注意事項", markers: &["注意", "制約", "例外"] },
];
const MANUAL_SECTIONS: &[ProfileSection] = &[
    ProfileSection { label: "対象操作", markers: &["対象", "操作", "利用者"] },
    ProfileSection { label: "手順", markers: &["手順", "方法", "操作手順"] },
    ProfileSection { label: "例外・エラー", markers: &["例外", "エラー", "失敗", "注意"] },
];
const MEMO_SECTIONS: &[ProfileSection] = &[
    ProfileSection { label: "主題", markers: &["主題", "論点", "目的"] },
    ProfileSection { label: "主張・結論", markers: &["主張", "結論", "見解", "考え"] },
];

fn profile_policy(profile: LintProfile) -> Option<(&'static [ProfileSection], Option<bool>)> {
    match profile {
        LintProfile::Proposal => Some((PROPOSAL_SECTIONS, Some(true))),
        LintProfile::Plan => Some((PLAN_SECTIONS, Some(false))),
        LintProfile::Approval => Some((APPROVAL_SECTIONS, Some(true))),
        LintProfile::Report => Some((REPORT_SECTIONS, Some(false))),
        LintProfile::Presentation => Some((PRESENTATION_SECTIONS, Some(false))),
        LintProfile::Minutes => Some((MINUTES_SECTIONS, None)),
        LintProfile::Guide => Some((GUIDE_SECTIONS, None)),
        LintProfile::Manual => Some((MANUAL_SECTIONS, None)),
        LintProfile::Memo => Some((MEMO_SECTIONS, Some(false))),
        LintProfile::Email => Some((&[], None)),
        LintProfile::Business | LintProfile::Technical | LintProfile::Casual => None,
    }
}

fn profile_diagnostic(rule_id: &str, severity: &str, text: &str, message: String) -> Diagnostic {
    Diagnostic {
        rule_id: rule_id.to_string(),
        code: rule_id.to_string(),
        do_not_fix_when: "文書目的に必要な項目の扱いは人が確認する。".to_string(),
        severity: severity.to_string(),
        line: 1,
        column: 1,
        length: 1,
        message,
        suggestion: "文書の目的に対応する見出しまたは明示的な記載を追加してください。".to_string(),
        excerpt: text.lines().find(|line| !line.trim().is_empty()).unwrap_or("").trim().to_string(),
        fix: None,
        location: None,
    }
}

fn analyze_document_profile(text: &str, profile: LintProfile, disabled_rules: &HashSet<String>) -> Vec<Diagnostic> {
    let Some((sections, evidence_policy)) = profile_policy(profile) else {
        return Vec::new();
    };
    let is_disabled = |rule_id: &str| {
        disabled_rules
            .iter()
            .any(|value| value.eq_ignore_ascii_case(rule_id))
    };
    let mut diagnostics = Vec::new();
    if !is_disabled("PROFILE-STRUCTURE") {
        for section in sections {
            if !section.markers.iter().any(|marker| text.contains(marker)) {
                diagnostics.push(profile_diagnostic(
                    "PROFILE-STRUCTURE",
                    "error",
                    text,
                    format!("{}の記載がない。", section.label),
                ));
            }
        }
    }
    if !is_disabled("PROFILE-EVIDENCE")
        && let Some(evidence_blocking) = evidence_policy
        && !PROFILE_EVIDENCE_MARKERS.iter().any(|marker| text.contains(marker))
    {
        diagnostics.push(profile_diagnostic(
            "PROFILE-EVIDENCE",
            if evidence_blocking { "error" } else { "info" },
            text,
            format!("{}では根拠を示す箇所がない。", match profile {
                LintProfile::Proposal => "提案書",
                LintProfile::Plan => "計画書",
                LintProfile::Approval => "承認依頼",
                LintProfile::Report => "報告書",
                LintProfile::Presentation => "プレゼンテーション",
                LintProfile::Memo => "メモ",
                _ => "文書",
            }),
        ));
    }
    diagnostics
}

pub fn analyze_text(text: &str) -> Result<LintReport, String> {
    analyze_text_with_options(text, &LintOptions::default())
}

pub fn analyze_text_with_options(text: &str, options: &LintOptions) -> Result<LintReport, String> {
    let segmenter = shared_segmenter()?;
    let sentences = extract_sentences(text, segmenter)?;
    let (summary, mut diagnostics) = analyze_business_japanese(&sentences, options);
    for diagnostic in &mut diagnostics {
        if matches!(diagnostic.rule_id.as_str(), "BIZ-07" | "BIZ-11") {
            diagnostic.severity = "warning".to_string();
        }
    }
    let mut gate = gate::analyze(text, options);
    let original_lines = options.original.as_ref().map(|original| original.lines().map(str::trim).filter(|line| !line.is_empty()).collect::<HashSet<_>>()).unwrap_or_default();
    let mut biz_advisory = Vec::new();
    diagnostics.retain(|diagnostic| {
        if !matches!(diagnostic.rule_id.as_str(), "BIZ-07" | "BIZ-11") { return true; }
        let raw_line = text.lines().nth(diagnostic.line.saturating_sub(1)).unwrap_or("").trim();
        if let Some(allowance) = options.allow.iter().find(|item| {
            let term = item.term.trim();
            !item.reason.trim().is_empty() && !term.is_empty() && raw_line.matches(term).count() == 1
        }) {
            gate.allowed_terms.push(crate::AllowedTerm {
                term: allowance.term.trim().to_string(),
                rule: diagnostic.rule_id.clone(),
                reason: allowance.reason.trim().to_string(),
            });
            let mut advisory = diagnostic.clone();
            advisory.severity = "info".to_string();
            advisory.message = format!("理由を付けて残す: {}", allowance.reason);
            biz_advisory.push(advisory);
            return false;
        }
        if original_lines.contains(raw_line) {
            let mut advisory = diagnostic.clone();
            advisory.severity = "info".to_string();
            advisory.message = format!("原文のままの行。{}", advisory.message);
            biz_advisory.push(advisory);
            return false;
        }
        true
    });
    diagnostics.extend(biz_advisory);
    for finding in gate.blocking.iter().chain(gate.advisory.iter()) {
        let duplicate_biz = (finding.rule_id == "connective_overuse" && diagnostics.iter().any(|item| item.rule_id == "BIZ-05" && item.line == finding.line))
            || (finding.rule_id == "hedge" && diagnostics.iter().any(|item| item.rule_id == "BIZ-08" && item.line == finding.line));
        if !duplicate_biz {
            diagnostics.push(gate_diagnostic(finding));
        }
    }
    diagnostics.extend(analyze_document_profile(text, options.profile, &options.disabled_rules));
    diagnostics.retain(|diagnostic| {
        !options.disabled_rules.iter().any(|rule| rule.eq_ignore_ascii_case(&diagnostic.rule_id))
    });
    let blocking = diagnostics.iter().filter(|diagnostic| matches!(diagnostic.rule_id.as_str(), "BIZ-07" | "BIZ-11")
        || (diagnostic.rule_id.starts_with("PROFILE-") && diagnostic.severity == "error")
        || gate.blocking.iter().any(|item| item.rule_id == diagnostic.rule_id && item.line == diagnostic.line)).cloned().collect::<Vec<_>>();
    let mut advisory = diagnostics.iter().filter(|diagnostic| !blocking.iter().any(|item| item.rule_id == diagnostic.rule_id && item.line == diagnostic.line)).cloned().collect::<Vec<_>>();
    advisory.extend(gate.allowed.iter().map(gate_diagnostic));
    let char_count = text.chars().count().max(1000) as f64;
    let weighted_count = blocking.len() as f64 * 12.0 + advisory.len() as f64 * 4.0;
    let penalty = (weighted_count * 1000.0 / char_count).round().clamp(0.0, 99.0) as u8;
    let score = 100_u8.saturating_sub(penalty);

    Ok(LintReport {
        status: if blocking.is_empty() { LintStatus::Pass } else { LintStatus::Reject },
        blocking,
        advisory,
        allowed_terms: gate.allowed_terms,
        score,
        summary,
        vocabulary_loaded: gate.vocabulary_loaded,
        limitations: Vec::new(),
        diff: None,
    })
}

pub fn attach_baseline_diff(report: &mut LintReport, baseline: &serde_json::Value) -> Result<(), String> {
    let baseline: BaselineLintReport = serde_json::from_value(baseline.clone())
        .map_err(|error| format!("baseline reportにはblockingとadvisoryが必要: {error}"))?;
    let current = report.blocking.iter().chain(&report.advisory)
        .map(LintDiffEntry::from_diagnostic)
        .collect::<Vec<_>>();
    let previous = baseline.blocking.into_iter().chain(baseline.advisory).collect::<Vec<_>>();
    let current_keys = current.iter().map(LintDiffEntry::fingerprint).collect::<HashSet<_>>();
    let previous_keys = previous.iter().map(LintDiffEntry::fingerprint).collect::<HashSet<_>>();
    let mut diff = LintDiff {
        resolved: previous.into_iter().filter(|entry| !current_keys.contains(&entry.fingerprint())).collect(),
        new: current.iter().filter(|entry| !previous_keys.contains(&entry.fingerprint())).cloned().collect(),
        persisting: current.into_iter().filter(|entry| previous_keys.contains(&entry.fingerprint())).collect(),
    };
    for entries in [&mut diff.resolved, &mut diff.new, &mut diff.persisting] {
        entries.sort_by(|left, right| left.line.cmp(&right.line)
            .then(left.column.cmp(&right.column))
            .then(left.rule_id.cmp(&right.rule_id))
            .then(left.excerpt.cmp(&right.excerpt))
            .then(left.location.as_ref().map(DocumentLocation::source_key).cmp(&right.location.as_ref().map(DocumentLocation::source_key))));
        entries.dedup();
    }
    report.diff = Some(diff);
    Ok(())
}

impl LintDiffEntry {
    fn from_diagnostic(item: &Diagnostic) -> Self {
        Self {
            rule_id: item.rule_id.clone(),
            severity: item.severity.clone(),
            line: item.line,
            column: item.column,
            excerpt: item.excerpt.clone(),
            location: item.location.clone(),
        }
    }

    fn fingerprint(&self) -> String {
        if let Some(location) = &self.location {
            format!("{}\0{}\0{}\0{}\0{}\0{}\0{}", self.rule_id, location.slide, location.container, location.part, location.paragraph, self.column, self.excerpt)
        } else {
            format!("{}\0{}\0{}\0{}", self.rule_id, self.line, self.column, self.excerpt)
        }
    }
}

fn extract_sentences(text: &str, segmenter: &Segmenter) -> Result<Vec<Sentence>, String> {
    let mut sentences = Vec::new();
    let mut in_code_block = false;
    let mut block_ignored_all = false;
    let mut block_ignored_rules = HashSet::new();
    let mut next_line_ignored_all = false;
    let mut next_line_ignored_rules = HashSet::new();

    for (line_index, raw_line) in text.lines().enumerate() {
        let trimmed = raw_line.trim();
        if trimmed.starts_with("```") {
            in_code_block = !in_code_block;
            continue;
        }
        if in_code_block {
            continue;
        }
        if let Some(directive) = parse_ignore_directive(trimmed) {
            match directive {
                IgnoreDirective::DisableAll => {
                    block_ignored_all = true;
                    block_ignored_rules.clear();
                }
                IgnoreDirective::DisableRules(rules) => {
                    block_ignored_all = false;
                    block_ignored_rules = rules;
                }
                IgnoreDirective::Enable => {
                    block_ignored_all = false;
                    block_ignored_rules.clear();
                }
                IgnoreDirective::DisableNextLineAll => next_line_ignored_all = true,
                IgnoreDirective::DisableNextLineRules(rules) => next_line_ignored_rules.extend(rules),
            }
            continue;
        }

        let ignored_all = block_ignored_all || next_line_ignored_all;
        let ignored_rules = block_ignored_rules
            .iter()
            .chain(next_line_ignored_rules.iter())
            .cloned()
            .collect::<HashSet<_>>();
        next_line_ignored_all = false;
        next_line_ignored_rules.clear();

        if trimmed.is_empty() || trimmed.starts_with('#') || trimmed.starts_with('|') || trimmed.starts_with("---") {
            continue;
        }

        let clean = trimmed.trim_start_matches("- ").trim_start_matches("* ").trim_start_matches("+ ");
        let base_column = raw_line.chars().take_while(|character| character.is_whitespace()).count() + 1;
        let prefix_length = trimmed.chars().count().saturating_sub(clean.chars().count());
        let mut offset = 0;
        for part in clean.split_inclusive('。') {
            let sentence_text = part.trim();
            if sentence_text.chars().count() >= 3 {
                let mut raw_tokens = segmenter.segment(Cow::Borrowed(sentence_text)).map_err(|error| error.to_string())?;
                let tokens = raw_tokens.iter_mut().map(|token| {
                    let surface = token.surface.as_ref().to_string();
                    let details = token.details();
                    TokenInfo {
                        surface: surface.clone(),
                        pos1: details.first().map(ToString::to_string).unwrap_or_else(|| "*".to_string()),
                        pos2: details.get(1).map(ToString::to_string).unwrap_or_else(|| "*".to_string()),
                        base: details.get(6).map(ToString::to_string).unwrap_or_else(|| surface),
                    }
                }).collect::<Vec<_>>();
                let ending = classify_ending(&tokens);
                sentences.push(Sentence {
                    line: line_index + 1,
                    column: base_column + prefix_length + offset + part.chars().take_while(|character| character.is_whitespace()).count(),
                    raw_line: raw_line.to_string(),
                    text: sentence_text.to_string(),
                    char_len: sentence_text.chars().count(),
                    tokens,
                    ending,
                    ignored_all,
                    ignored_rules: ignored_rules.clone(),
                });
            }
            offset += part.chars().count();
        }
    }

    Ok(sentences)
}

fn parse_ignore_directive(line: &str) -> Option<IgnoreDirective> {
    let inner = line.strip_prefix("<!--")?.strip_suffix("-->")?.trim();
    if inner == "ja-biz-lint-enable" {
        return Some(IgnoreDirective::Enable);
    }
    if let Some(rest) = inner.strip_prefix("ja-biz-lint-disable-next-line") {
        let rules = parse_rule_list(rest);
        return Some(if rules.is_empty() {
            IgnoreDirective::DisableNextLineAll
        } else {
            IgnoreDirective::DisableNextLineRules(rules)
        });
    }
    if let Some(rest) = inner.strip_prefix("ja-biz-lint-disable") {
        let rules = parse_rule_list(rest);
        return Some(if rules.is_empty() {
            IgnoreDirective::DisableAll
        } else {
            IgnoreDirective::DisableRules(rules)
        });
    }
    None
}

fn parse_rule_list(value: &str) -> HashSet<String> {
    value
        .split(|character: char| character == ',' || character.is_whitespace())
        .filter(|item| !item.is_empty())
        .map(str::to_ascii_uppercase)
        .collect()
}

fn analyze_business_japanese(sentences: &[Sentence], options: &LintOptions) -> (MetricsSummary, Vec<Diagnostic>) {
    let mut diagnostics = Vec::new();
    let thresholds = options.profile.thresholds();
    let total_sentences = sentences.len();
    let total_tokens = sentences.iter().map(|sentence| sentence.tokens.len()).sum::<usize>();
    let lengths = sentences.iter().map(|sentence| sentence.char_len as f64).collect::<Vec<_>>();
    let avg_sentence_chars = if total_sentences == 0 { 0.0 } else { lengths.iter().sum::<f64>() / total_sentences as f64 };
    let variance = if total_sentences == 0 { 0.0 } else {
        lengths.iter().map(|length| (length - avg_sentence_chars).powi(2)).sum::<f64>() / total_sentences as f64
    };
    let sentence_length_cv = if avg_sentence_chars > 0.0 { variance.sqrt() / avg_sentence_chars } else { 0.0 };

    for sentence in sentences.iter().filter(|sentence| sentence.char_len > thresholds.max_sentence_chars) {
        diagnostics.push(diagnostic(sentence, "BIZ-01", "warning", sentence.char_len,
            format!("一文が長すぎます（{}文字 / 上限{}文字）。", sentence.char_len, thresholds.max_sentence_chars),
            "接続詞や修飾節を境に分け、一文一義にしてください。"));
    }
    if total_sentences >= 3 && sentence_length_cv < 0.25 {
        let first = &sentences[0];
        diagnostics.push(diagnostic(first, "BIZ-01", "info", first.char_len,
            format!("文長の変化が小さい状態です（CV={:.2} / 参考値0.25以上）。", sentence_length_cv),
            "短い結論文または補足文を混ぜ、文長の緩急をつけてください。"));
    }

    let formal_nouns = ["こと", "もの", "ため", "場合", "点", "面"];
    let abstract_conjunctions = ["したがって", "さらに", "一方で", "重要なのは", "加えて"];
    let mut formal_noun_count = 0;
    let mut sahen_noun_count = 0;
    let mut passive_count = 0;
    let mut word_frequency = HashMap::<String, usize>::new();

    for sentence in sentences {
        let mut no_chain = 0;
        let mut subject_position = None;
        let mut consecutive_kanji = 0;
        for (index, token) in sentence.tokens.iter().enumerate() {
            if token.surface == "の" && token.pos1 == "助詞" {
                no_chain += 1;
                if no_chain == 3 {
                    diagnostics.push(diagnostic(sentence, "BIZ-02", "warning", sentence.char_len,
                        "助詞「の」が3回以上続く名詞句です。",
                        "形式名詞や「の」の連鎖を減らし、動詞を使って関係を明確にしてください。"));
                }
            } else if token.pos1 != "名詞" && token.pos1 != "接頭詞" {
                no_chain = 0;
            }

            if token.pos1 == "名詞" && formal_nouns.contains(&token.base.as_str()) {
                formal_noun_count += 1;
            }
            if token.pos1 == "名詞" && token.pos2 == "サ変接続" {
                sahen_noun_count += 1;
            }
            if token.base == "れる" || token.base == "られる" || matches!(token.surface.as_str(), "れる" | "られる") {
                passive_count += 1;
            }
            if matches!(token.pos1.as_str(), "名詞" | "動詞" | "形容詞") && token.base != "*" {
                *word_frequency.entry(token.base.clone()).or_insert(0) += 1;
            }

            if token.pos1 == "助詞" && (token.surface == "は" || token.surface == "が") && subject_position.is_none() {
                subject_position = Some(index);
            } else if let Some(position) = subject_position {
                if matches!(token.pos1.as_str(), "動詞" | "形容詞" | "助動詞") && index >= sentence.tokens.len().saturating_sub(4) {
                    let span = index.saturating_sub(position);
                    if span > 35 {
                        diagnostics.push(diagnostic(sentence, "BIZ-04", "warning", sentence.char_len,
                            format!("主語から述語までが離れすぎています（{}形態素 / 目安35以内）。", span),
                            "長い修飾節を前へ出すか、主語と述語を近づけてください。"));
                    }
                    subject_position = None;
                }
            }

            for character in token.surface.chars() {
                if ('\u{4E00}'..='\u{9FFF}').contains(&character) {
                    consecutive_kanji += 1;
                } else {
                    if consecutive_kanji >= 9 {
                        diagnostics.push(diagnostic(sentence, "BIZ-05", "info", sentence.char_len,
                            format!("漢字が{}文字連続しています。", consecutive_kanji),
                            "漢語の連鎖を避け、助詞や動詞で関係を開いてください。"));
                    }
                    consecutive_kanji = 0;
                }
            }
        }
        if consecutive_kanji >= 9 {
            diagnostics.push(diagnostic(sentence, "BIZ-05", "info", sentence.char_len,
                format!("漢字が{}文字連続しています。", consecutive_kanji),
                "漢語の連鎖を避け、助詞や動詞で関係を開いてください。"));
        }
        if sentence.tokens.first().is_some_and(|token| abstract_conjunctions.contains(&token.surface.as_str())) {
            diagnostics.push(diagnostic(sentence, "BIZ-05", "info", sentence.tokens[0].surface.chars().count(),
                format!("抽象的な接続詞「{}」で文を始めています。", sentence.tokens[0].surface),
                "前の文との論理が自明なら接続詞を削り、事実や結論から始めてください。"));
        }
    }

    let mut ending_counts = HashMap::<&str, usize>::new();
    for sentence in sentences {
        *ending_counts.entry(sentence.ending.as_str()).or_insert(0) += 1;
    }
    let ending_entropy = if total_sentences == 0 { 0.0 } else {
        ending_counts.values().map(|count| {
            let probability = *count as f64 / total_sentences as f64;
            -probability * probability.log2()
        }).sum::<f64>()
    };
    for index in 2..sentences.len() {
        if sentences[index].ending == sentences[index - 1].ending && sentences[index].ending == sentences[index - 2].ending {
            let sentence = &sentences[index];
            diagnostics.push(diagnostic(sentence, "BIZ-03", "info", sentence.char_len,
                format!("同じ文末「{}」が3文続いています。", sentence.ending),
                "接続した文の役割を確認し、必要なら文末を統一するのではなく文構造を変えてください。"));
        }
    }

    let denominator = total_tokens.max(1) as f64;
    let formal_noun_ratio = formal_noun_count as f64 / denominator;
    let sahen_noun_ratio = sahen_noun_count as f64 / denominator;
    let passive_ratio = passive_count as f64 / denominator;
    let yules_k = calculate_yules_k(&word_frequency);
    if formal_noun_ratio > 0.06 {
        if let Some(sentence) = sentences.first() {
            diagnostics.push(diagnostic(sentence, "BIZ-02", "warning", sentence.char_len,
                format!("形式名詞の比率が高い状態です（{:.1}% / 目安6%以下）。", formal_noun_ratio * 100.0),
                "「こと」「ため」「場合」を減らし、動詞で直接表現してください。"));
        }
    }
    if sahen_noun_ratio > 0.22 {
        if let Some(sentence) = sentences.first() {
            diagnostics.push(diagnostic(sentence, "BIZ-05", "warning", sentence.char_len,
                format!("抽象的なサ変名詞の比率が高い状態です（{:.1}% / 目安22%以下）。", sahen_noun_ratio * 100.0),
                "「推進」「実施」「検討」などを具体的な動作と担当者へ置き換えてください。"));
        }
    }
    if passive_ratio > 0.15 {
        if let Some(sentence) = sentences.first() {
            diagnostics.push(diagnostic(sentence, "BIZ-06", "warning", sentence.char_len,
                format!("受動態の比率が高い状態です（{:.1}% / 目安15%以下）。", passive_ratio * 100.0),
                "人や組織を主語にし、誰が何をするかが分かる文へ変更してください。"));
        }
    }
    if yules_k > 180.0 && total_tokens >= 30 {
        if let Some(sentence) = sentences.first() {
            diagnostics.push(diagnostic(sentence, "BIZ-05", "info", sentence.char_len,
                format!("語彙の反復が集中しています（Yule's K={:.1} / 参考値180以下）。", yules_k),
                "同じ抽象語の反復を減らし、具体的な業務名や動作へ言い換えてください。"));
        }
    }

    analyze_extended_rules(sentences, options, &mut diagnostics);
    diagnostics.retain(|item| {
        if options.disabled_rules.iter().any(|rule| rule.eq_ignore_ascii_case(&item.rule_id)) {
            return false;
        }
        if matches!(item.rule_id.as_str(), "BIZ-07" | "BIZ-11") {
            return true;
        }
        !sentences.iter().any(|sentence| {
            sentence.line == item.line
                && (sentence.ignored_all || sentence.ignored_rules.contains(&item.rule_id))
        })
    });

    (MetricsSummary {
        total_sentences,
        total_tokens,
        avg_sentence_chars: round(avg_sentence_chars),
        sentence_length_cv: round(sentence_length_cv),
        formal_noun_ratio: round(formal_noun_ratio),
        ending_entropy: round(if ending_entropy == -0.0 { 0.0 } else { ending_entropy }),
        sahen_noun_ratio: round(sahen_noun_ratio),
        yules_k: round(yules_k),
        passive_ratio: round(passive_ratio),
    }, diagnostics)
}

fn analyze_extended_rules(sentences: &[Sentence], options: &LintOptions, diagnostics: &mut Vec<Diagnostic>) {
    let thresholds = options.profile.thresholds();

    for sentence in sentences {
        check_biz07_honorifics(sentence, diagnostics);
        check_biz09_katakana_density(sentence, options, thresholds, diagnostics);
        check_biz10_punctuation_and_topic(sentence, thresholds, diagnostics);
        check_read01_double_negative(sentence, diagnostics);
        check_read02_kanji_run(sentence, diagnostics);
        check_read03_buried_list(sentence, diagnostics);
    }
    check_biz08_hedging(sentences, diagnostics);
    check_biz11_orthographic_variants(sentences, diagnostics);
}

fn check_read01_double_negative(sentence: &Sentence, diagnostics: &mut Vec<Diagnostic>) {
    const PATTERNS: &[&str] = &["ないわけではない", "なくはない", "ないことはない", "ないとは言えない", "知らないでもない"];
    const NORMALIZED_FORMS: &[&str] = &["ないといけない", "なければならない", "ざるを得ない", "なくてもよい", "ない場合"];
    if NORMALIZED_FORMS.iter().any(|phrase| sentence.text.contains(phrase)) {
        return;
    }
    let Some(pattern) = PATTERNS.iter().find(|pattern| sentence.text.contains(**pattern)) else {
        return;
    };
    let mut item = diagnostic(
        sentence,
        "READ-01",
        "info",
        sentence.char_len,
        format!("二重否定の候補「{pattern}」を検出しました。"),
        "真偽を変えずに肯定文へ直せるか確認してください。",
    );
    item.do_not_fix_when = "控えめな肯定を意図しており、肯定文では意味や確度が変わる場合".to_string();
    diagnostics.push(item);
}

fn check_read02_kanji_run(sentence: &Sentence, diagnostics: &mut Vec<Diagnostic>) {
    let mut run = 0usize;
    let mut longest = 0usize;
    for character in sentence.text.chars() {
        if ('\u{3400}'..='\u{9FFF}').contains(&character) || ('\u{F900}'..='\u{FAFF}').contains(&character) {
            run += 1;
            longest = longest.max(run);
        } else {
            run = 0;
        }
    }
    if longest < 8 {
        return;
    }
    let mut item = diagnostic(
        sentence,
        "READ-02",
        "info",
        longest,
        format!("漢字が{longest}字以上連続しています。"),
        "固有名詞でない場合は、動詞を入れるか文を分けて語の切れ目を示してください。",
    );
    item.do_not_fix_when = "法令名、組織名、製品名など、分解できない固有名詞の場合".to_string();
    diagnostics.push(item);
}

fn check_read03_buried_list(sentence: &Sentence, diagnostics: &mut Vec<Diagnostic>) {
    let comma_count = sentence.text.matches('、').count();
    if sentence.char_len < 50 || comma_count < 3 {
        return;
    }
    let mut item = diagnostic(
        sentence,
        "READ-03",
        "info",
        sentence.char_len,
        format!("長い文に列挙候補が{comma_count}か所以上埋め込まれています。"),
        "同格の列挙なら箇条書きか表へ分け、因果や手順なら文の関係を示してください。",
    );
    item.do_not_fix_when = "項目の並びが短く、読み順や因果を文中で保つ必要がある場合".to_string();
    diagnostics.push(item);
}

fn check_biz07_honorifics(sentence: &Sentence, diagnostics: &mut Vec<Diagnostic>) {
    const REPLACEMENTS: &[(&str, &str, &str)] = &[
        ("おっしゃられる", "おっしゃる", "二重敬語を「おっしゃる」に修正"),
        ("ご覧になられる", "ご覧になる", "二重敬語を「ご覧になる」に修正"),
        ("お見えになられる", "お見えになる", "二重敬語を「お見えになる」に修正"),
        ("お越しになられる", "お越しになる", "二重敬語を「お越しになる」に修正"),
        ("伺わせていただく", "伺う", "過剰な敬語を「伺う」に修正"),
        ("拝見させていただく", "拝見する", "過剰な敬語を「拝見する」に修正"),
        ("拝読させていただく", "拝読する", "過剰な敬語を「拝読する」に修正"),
    ];

    for (incorrect, correct, label) in REPLACEMENTS {
        for (start, matched) in sentence.text.match_indices(incorrect) {
            diagnostics.push(diagnostic_with_fix(
                sentence,
                "BIZ-07",
                "warning",
                start,
                start + matched.len(),
                format!("敬語表現「{incorrect}」に不要な重複があります。"),
                format!("「{correct}」へ簡潔にしてください。"),
                correct,
                label,
            ));
        }
    }

    let repeated = sentence.text.matches("させていただ").count();
    if repeated >= 2 {
        diagnostics.push(diagnostic(
            sentence,
            "BIZ-07",
            "info",
            sentence.char_len,
            format!("「〜させていただく」が1段落内に{repeated}回あります。"),
            "一部を「します」「いたします」にし、丁寧さを維持しながら重複を減らしてください。",
        ));
    }
}

fn check_biz08_hedging(sentences: &[Sentence], diagnostics: &mut Vec<Diagnostic>) {
    const HEDGES: &[&str] = &[
        "と思われます",
        "と考えられます",
        "的な",
        "検討いたします",
        "諸般の事情により",
        "差し支えなければ",
        "恐縮ですが",
        "かもしれません",
        "という認識です",
    ];
    let hedge_count = |sentence: &Sentence| HEDGES
        .iter()
        .map(|phrase| sentence.text.matches(phrase).count())
        .sum::<usize>();
    let mut emitted_lines = HashSet::new();
    let mut line_start = 0;

    while line_start < sentences.len() {
        let line = sentences[line_start].line;
        let mut line_end = line_start + 1;
        while line_end < sentences.len() && sentences[line_end].line == line {
            line_end += 1;
        }
        let count = sentences[line_start..line_end].iter().map(hedge_count).sum::<usize>();
        if count >= 2 {
            let sentence = &sentences[line_start];
            diagnostics.push(diagnostic(
                sentence,
                "BIZ-08",
                "warning",
                sentence.char_len,
                format!("結論を弱める表現が1段落内に{count}箇所集中しています。"),
                "結論、依頼、責任者が分かる断定表現へ置き換えてください。",
            ));
            emitted_lines.insert(line);
        }
        line_start = line_end;
    }

    let document_count = sentences.iter().map(hedge_count).sum::<usize>();
    let ratio = document_count as f64 / sentences.len().max(1) as f64;
    if document_count >= 2 && ratio >= 0.3 {
        if let Some(sentence) = sentences.iter().find(|sentence| hedge_count(sentence) > 0 && !emitted_lines.contains(&sentence.line)) {
            diagnostics.push(diagnostic(
                sentence,
                "BIZ-08",
                "info",
                sentence.char_len,
                format!("曖昧表現が文書内に{document_count}箇所あり、文数に対する比率が高い状態です。"),
                "必要な情報のみ断定し、不確実な点は条件と根拠を分けて記載してください。",
            ));
        }
    }
}

fn check_biz09_katakana_density(
    sentence: &Sentence,
    options: &LintOptions,
    thresholds: ProfileThresholds,
    diagnostics: &mut Vec<Diagnostic>,
) {
    if sentence.tokens.len() < 6 {
        return;
    }
    let katakana_words = sentence.tokens.iter()
        .filter(|token| token.pos1 == "名詞")
        .map(|token| token.surface.as_str())
        .filter(|word| word.chars().count() >= 3)
        .filter(|word| !options.custom_dictionary.contains(*word))
        .filter(|word| is_katakana_word(word))
        .collect::<Vec<_>>();
    let ratio = katakana_words.len() as f64 / sentence.tokens.len() as f64;
    if katakana_words.len() >= thresholds.katakana_count_limit && ratio >= thresholds.katakana_ratio_limit {
        diagnostics.push(diagnostic(
            sentence,
            "BIZ-09",
            "info",
            sentence.char_len,
            format!("カタカナ語が密集しています（{}語 / {:.0}%）。", katakana_words.len(), ratio * 100.0),
            "初出の用語定義や、読者にとって分かりやすい日本語への言い換えを検討してください。",
        ));
    }
}

fn check_biz10_punctuation_and_topic(
    sentence: &Sentence,
    thresholds: ProfileThresholds,
    diagnostics: &mut Vec<Diagnostic>,
) {
    let comma_count = sentence.text.matches('、').count();
    if comma_count > thresholds.max_commas {
        diagnostics.push(diagnostic(
            sentence,
            "BIZ-10",
            "warning",
            sentence.char_len,
            format!("一文内の読点が多すぎます（{}個 / 上限{}個）。", comma_count, thresholds.max_commas),
            "読点の位置で文を分け、各文の主語と述語の関係を単純化してください。",
        ));
    }

    let mut bracket_depth = 0_usize;
    let mut topic_count = 0_usize;
    for token in &sentence.tokens {
        match token.surface.as_str() {
            "「" | "（" | "(" => bracket_depth += 1,
            "」" | "）" | ")" => bracket_depth = bracket_depth.saturating_sub(1),
            "は" if bracket_depth == 0 && token.pos1 == "助詞" => topic_count += 1,
            _ => {}
        }
    }
    if topic_count >= 2 {
        diagnostics.push(diagnostic(
            sentence,
            "BIZ-10",
            "info",
            sentence.char_len,
            "一文内に主題を示す助詞「は」が2回以上あります。",
            "対比表現でない場合は、一文一義になるよう文を分けてください。",
        ));
    }
}

fn check_biz11_orthographic_variants(sentences: &[Sentence], diagnostics: &mut Vec<Diagnostic>) {
    const VARIANTS: &[(&str, &str)] = &[
        ("行う", "行なう"),
        ("いただく", "頂く"),
        ("ください", "下さい"),
        ("できる", "出来る"),
        ("および", "及び"),
        ("または", "又は"),
        ("さらに", "更に"),
        ("すでに", "既に"),
    ];

    for (canonical, variant) in VARIANTS {
        let canonical_occurrences = collect_occurrences(sentences, canonical);
        let variant_occurrences = collect_occurrences(sentences, variant);
        if canonical_occurrences.is_empty() || variant_occurrences.is_empty() {
            continue;
        }
        let (target, incorrect, incorrect_occurrences) = if canonical_occurrences.len() >= variant_occurrences.len() {
            (*canonical, *variant, variant_occurrences)
        } else {
            (*variant, *canonical, canonical_occurrences)
        };
        for (sentence, start, end) in incorrect_occurrences {
            diagnostics.push(diagnostic_with_fix(
                sentence,
                "BIZ-11",
                "warning",
                start,
                end,
                format!("文書内で「{target}」と「{incorrect}」の表記が混在しています。"),
                format!("多数派の「{target}」へ統一してください。"),
                target,
                &format!("「{incorrect}」を「{target}」に統一"),
            ));
        }
    }

    for sentence in sentences {
        let mut byte_index = 0;
        while byte_index < sentence.text.len() {
            let character = sentence.text[byte_index..].chars().next().unwrap();
            if !is_fullwidth_alphanumeric(character) {
                byte_index += character.len_utf8();
                continue;
            }
            let start = byte_index;
            let mut replacement = String::new();
            while byte_index < sentence.text.len() {
                let current = sentence.text[byte_index..].chars().next().unwrap();
                if !is_fullwidth_alphanumeric(current) {
                    break;
                }
                replacement.push(to_halfwidth_alphanumeric(current));
                byte_index += current.len_utf8();
            }
            diagnostics.push(diagnostic_with_fix(
                sentence,
                "BIZ-11",
                "info",
                start,
                byte_index,
                "全角英数字が含まれています。".to_string(),
                "ASCIIの半角英数字へ統一してください。".to_string(),
                &replacement,
                &format!("半角の「{replacement}」に変換"),
            ));
        }
    }
}

fn collect_occurrences<'a>(sentences: &'a [Sentence], needle: &str) -> Vec<(&'a Sentence, usize, usize)> {
    let mut occurrences = Vec::new();
    for sentence in sentences {
        for (start, _) in sentence.text.match_indices(needle) {
            occurrences.push((sentence, start, start + needle.len()));
        }
    }
    occurrences
}

fn diagnostic_with_fix(
    sentence: &Sentence,
    rule_id: &str,
    severity: &str,
    start: usize,
    end: usize,
    message: impl Into<String>,
    suggestion: impl Into<String>,
    replacement: &str,
    label: &str,
) -> Diagnostic {
    let suggestion = suggestion.into();
    let mut item = diagnostic(
        sentence,
        rule_id,
        severity,
        sentence.text[start..end].chars().count(),
        message,
        &suggestion,
    );
    item.column = sentence.column + sentence.text[..start].chars().count();
    item.excerpt = sentence.text[start..end].to_string();
    let prefix_utf16 = sentence.raw_line
        .chars()
        .take(sentence.column.saturating_sub(1))
        .map(char::len_utf16)
        .sum::<usize>();
    item.fix = Some(TextFix {
        line: sentence.line,
        start_column: prefix_utf16 + sentence.text[..start].encode_utf16().count(),
        end_column: prefix_utf16 + sentence.text[..end].encode_utf16().count(),
        replacement: replacement.to_string(),
        label: label.to_string(),
    });
    item
}

fn is_katakana_word(value: &str) -> bool {
    value.chars().all(|character| ('\u{30A1}'..='\u{30F6}').contains(&character) || character == 'ー')
}

fn is_fullwidth_alphanumeric(character: char) -> bool {
    matches!(character, '０'..='９' | 'Ａ'..='Ｚ' | 'ａ'..='ｚ')
}

fn to_halfwidth_alphanumeric(character: char) -> char {
    char::from_u32(character as u32 - 0xFEE0).unwrap_or(character)
}

fn classify_ending(tokens: &[TokenInfo]) -> String {
    let Some(last) = tokens.iter().rfind(|token| token.pos1 != "記号") else {
        return "その他".to_string();
    };
    if last.base == "ます" || matches!(last.surface.as_str(), "ます" | "ました" | "ません") {
        "ます調".to_string()
    } else if last.base == "です" || matches!(last.surface.as_str(), "です" | "でした" | "である") {
        "です・である調".to_string()
    } else if last.base == "れる" || last.base == "られる" || matches!(last.surface.as_str(), "れる" | "られる") {
        "受動態".to_string()
    } else if last.pos1 == "名詞" {
        "体言止め".to_string()
    } else {
        "その他".to_string()
    }
}

fn calculate_yules_k(frequencies: &HashMap<String, usize>) -> f64 {
    let token_count = frequencies.values().sum::<usize>();
    if token_count < 2 { return 0.0; }
    let mut spectrum = HashMap::<usize, usize>::new();
    for frequency in frequencies.values() {
        *spectrum.entry(*frequency).or_insert(0) += 1;
    }
    let repeated = spectrum.iter().map(|(frequency, types)| frequency.pow(2) * types).sum::<usize>() as f64;
    10_000.0 * (repeated - token_count as f64) / (token_count as f64).powi(2)
}

fn diagnostic(sentence: &Sentence, rule_id: &str, severity: &str, length: usize, message: impl Into<String>, suggestion: &str) -> Diagnostic {
    Diagnostic {
        rule_id: rule_id.to_string(),
        code: rule_id.to_string(),
        do_not_fix_when: String::new(),
        severity: severity.to_string(),
        line: sentence.line,
        column: sentence.column,
        length,
        message: message.into(),
        suggestion: suggestion.to_string(),
        excerpt: sentence.text.clone(),
        fix: None,
        location: None,
    }
}

fn gate_diagnostic(finding: &gate::GateFinding) -> Diagnostic {
    let fix = finding.fix.clone();
    Diagnostic {
        rule_id: finding.rule_id.clone(),
        code: finding.code.clone(),
        do_not_fix_when: finding.do_not_fix_when.clone(),
        severity: finding.severity.clone(),
        line: finding.line,
        column: finding.column,
        length: finding.length,
        message: finding.message.clone(),
        suggestion: finding.suggestion.clone(),
        excerpt: finding.excerpt.clone(),
        fix,
        location: None,
    }
}

fn round(value: f64) -> f64 {
    (value * 1000.0).round() / 1000.0
}

#[cfg(test)]
mod tests {
    use super::*;

    fn all_diagnostics(report: &LintReport) -> impl Iterator<Item = &Diagnostic> {
        report.blocking.iter().chain(report.advisory.iter())
    }

    #[test]
    fn reports_long_sentences_and_preserves_location() {
        let text = format!("# 見出し\n\n{}。\n", "日本語の文章".repeat(18));
        let report = analyze_text(&text).unwrap();
        let diagnostic = all_diagnostics(&report).find(|item| item.rule_id == "BIZ-01").unwrap();
        assert_eq!(diagnostic.line, 3);
        assert_eq!(diagnostic.column, 1);
    }

    #[test]
    fn ignores_fenced_code() {
        let report = analyze_text("```rust\nlet message = \"推進推進推進。\";\n```\n通常文です。\n").unwrap();
        assert_eq!(report.summary.total_sentences, 1);
    }

    #[test]
    fn detects_nominalization_and_document_ending_patterns() {
        let report = analyze_text("顧客満足度の向上のための施策の実施を行います。担当者が確認します。担当者が報告します。担当者が共有します。\n").unwrap();
        assert!(all_diagnostics(&report).any(|item| item.rule_id == "BIZ-02"));
        assert!(all_diagnostics(&report).any(|item| item.rule_id == "BIZ-03"));
    }

    #[test]
    fn detects_long_subject_predicate_distance() {
        let middle = "顧客要件仕様確認項目".repeat(8);
        let report = analyze_text(&format!("担当者は、{middle}を確認します。")).unwrap();
        assert!(all_diagnostics(&report).any(|item| item.rule_id == "BIZ-04"));
    }

    #[test]
    fn detects_abstract_business_vocabulary() {
        let report = analyze_text("さらに、業務最適化推進実施課題抽出対応強化を行います。\n").unwrap();
        assert!(all_diagnostics(&report).any(|item| item.rule_id == "BIZ-05"));
        assert!(report.summary.sahen_noun_ratio > 0.0);
    }

    #[test]
    fn detects_passive_voice_concentration() {
        let report = analyze_text("報告書が作成される。資料が確認される。結果が共有される。対応が求められる。\n").unwrap();
        assert!(report.summary.passive_ratio > 0.15);
        assert!(all_diagnostics(&report).any(|item| item.rule_id == "BIZ-06"));
    }

    #[test]
    fn creates_utf16_safe_honorific_fix() {
        let report = analyze_text("📝部長がおっしゃられる通りです。").unwrap();
        let diagnostic = all_diagnostics(&report).find(|item| item.rule_id == "BIZ-07").unwrap();
        let text_fix = diagnostic.fix.as_ref().unwrap();
        assert_eq!(text_fix.start_column, 5);
        assert_eq!(text_fix.end_column, 12);
        assert_eq!(text_fix.replacement, "おっしゃる");

        let mut units = "📝部長がおっしゃられる通りです。".encode_utf16().collect::<Vec<_>>();
        units.splice(text_fix.start_column..text_fix.end_column, text_fix.replacement.encode_utf16());
        assert_eq!(String::from_utf16(&units).unwrap(), "📝部長がおっしゃる通りです。");
    }

    #[test]
    fn detects_extended_business_writing_rules() {
        let report = analyze_text(concat!(
            "諸般の事情により、スケジュール的な調整を検討いたします。\n",
            "アジェンダのコンセンサスをプライオリティ高くコミットする。\n",
            "本件は、昨日の会議で、関係者が、合意した通り、対応は来週実施します。\n"
        )).unwrap();
        assert!(all_diagnostics(&report).any(|item| item.rule_id == "BIZ-08"));
        assert!(all_diagnostics(&report).any(|item| item.rule_id == "BIZ-09"));
        assert!(all_diagnostics(&report).any(|item| item.rule_id == "BIZ-10"));
    }

    #[test]
    fn detects_and_fixes_orthographic_variants_and_fullwidth_text() {
        let report = analyze_text(concat!(
            "確認を行う。レビューを行う。\n",
            "サーバーＡＰＩのバージョン２０２６を行なう。\n"
        )).unwrap();
        let biz11 = all_diagnostics(&report).filter(|item| item.rule_id == "BIZ-11").collect::<Vec<_>>();
        assert!(biz11.len() >= 3);
        assert!(biz11.iter().all(|item| item.fix.is_some()));
        assert!(biz11.iter().any(|item| item.fix.as_ref().unwrap().replacement == "API"));
        assert!(biz11.iter().any(|item| item.fix.as_ref().unwrap().replacement == "行う"));
    }

    #[test]
    fn honors_profile_dictionary_disabled_rule_and_inline_ignores() {
        let mut options = LintOptions {
            profile: LintProfile::Technical,
            ..LintOptions::default()
        };
        options.custom_dictionary.insert("アジェンダ".to_string());
        options.custom_dictionary.insert("コンセンサス".to_string());
        options.disabled_rules.insert("BIZ-08".to_string());
        let report = analyze_text_with_options(concat!(
            "<!-- ja-biz-lint-disable-next-line BIZ-07 -->\n",
            "おっしゃられる通り、諸般の事情により検討いたします。\n",
            "アジェンダのコンセンサスをプライオリティ高くコミットする。\n"
        ), &options).unwrap();
        assert!(report.blocking.iter().any(|item| item.rule_id == "BIZ-07"));
        assert!(!all_diagnostics(&report).any(|item| item.rule_id == "BIZ-08"));
        assert!(!all_diagnostics(&report).any(|item| item.rule_id == "BIZ-09"));
    }

    #[test]
    fn ignores_directives_inside_code_fences() {
        let report = analyze_text(concat!(
            "```markdown\n",
            "<!-- ja-biz-lint-disable -->\n",
            "```\n",
            "部長がおっしゃられる通りです。\n"
        )).unwrap();
        assert!(all_diagnostics(&report).any(|item| item.rule_id == "BIZ-07"));
    }

    #[test]
    fn detects_repeated_hedges_across_sentences() {
        let report = analyze_text("本件を検討いたします。次も検討いたします。通常の報告です。\n").unwrap();
        assert!(all_diagnostics(&report).any(|item| item.rule_id == "BIZ-08"));
    }

    #[test]
    fn separates_blocking_and_advisory_and_keeps_long_text_score_above_zero() {
        let report = analyze_text(concat!(
            "部長がおっしゃられる通りです。",
            "確認を行う。確認を行なう。",
            "社内の業務推進施策を実施します。"
        )).unwrap();
        assert!(!report.blocking.is_empty());
        assert!(report.status == LintStatus::Reject);
        assert!(report.blocking.iter().all(|item| matches!(item.rule_id.as_str(), "BIZ-07" | "BIZ-11")));

        let text = "顧客満足度向上施策を実施します。".repeat(100);
        let report = analyze_text(&text).unwrap();
        assert!(report.score > 0);
    }

    #[test]
    fn handles_empty_input_without_false_low_diversity() {
        let report = analyze_text("\n# 見出し\n").unwrap();
        assert_eq!(report.status, LintStatus::Pass);
        assert_eq!(report.score, 100);
        assert_eq!(report.summary.total_sentences, 0);
        assert!(report.blocking.is_empty());
        assert!(report.advisory.is_empty());
    }
}
