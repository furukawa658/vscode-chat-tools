pub mod bold;
pub mod mask;
pub mod rules;
pub mod vocabulary;

use crate::LintOptions;

#[derive(Debug, Clone)]
pub struct GateFinding {
    pub rule_id: String,
    pub code: String,
    pub severity: String,
    pub line: usize,
    pub column: usize,
    pub length: usize,
    pub message: String,
    pub suggestion: String,
    pub excerpt: String,
    pub fix: Option<crate::TextFix>,
    pub do_not_fix_when: String,
}

#[derive(Debug, Default)]
pub struct GateResult {
    pub blocking: Vec<GateFinding>,
    pub advisory: Vec<GateFinding>,
    pub allowed: Vec<GateFinding>,
    pub allowed_terms: Vec<crate::AllowedTerm>,
    pub vocabulary_loaded: bool,
}

pub fn analyze(text: &str, options: &LintOptions) -> GateResult {
    let lines = mask::scan_lines(text);
    let mut result = GateResult { vocabulary_loaded: false, ..Default::default() };
    let vocabulary = vocabulary::load(options);
    result.vocabulary_loaded = vocabulary.is_some();

    for line in &lines {
        if line.kind == "table" || line.kind == "heading" {
            continue;
        }
        rules::scan_line(line, &vocabulary, options, &mut result);
    }

    rules::scan_document(text, &lines, &mut result);

    let original_lines = options.original.as_ref().map(|original| {
        original.lines().map(str::trim).filter(|line| !line.is_empty()).collect::<std::collections::HashSet<_>>()
    });

    let mut blocking = Vec::new();
    for finding in std::mem::take(&mut result.blocking) {
        let raw_line = text.lines().nth(finding.line.saturating_sub(1)).unwrap_or("");
        let allowed = options.allow.iter().find(|item| {
            let term = item.term.trim();
            let vocabulary_finding = matches!(finding.rule_id.as_str(), "banned_term" | "caution_term" | "big_word");
            let basic_match = !item.reason.trim().is_empty()
                && !term.is_empty()
                && vocabulary_finding
                && raw_line.matches(term).count() == 1
                && {
                    let chars = term.chars().collect::<Vec<_>>();
                    let tail_len = chars.len().min(4);
                    let tail = chars[chars.len().saturating_sub(tail_len)..].iter().collect::<String>();
                    raw_line.matches(&tail).count() == 1
                };
            if !basic_match {
                return false;
            }
            let structured = item.path.is_some() || item.original.is_some() || item.source_sha256.is_some();
            if !structured {
                return true;
            }
            let Some(path) = item.path.as_deref().filter(|value| !value.trim().is_empty()) else { return false; };
            let Some(original) = item.original.as_deref().filter(|value| !value.is_empty()) else { return false; };
            let Some(source_sha256) = item.source_sha256.as_deref().filter(|value| !value.trim().is_empty()) else { return false; };
            let expected_path = options.source_locations.get(&finding.line)
                .map(String::as_str)
                .or(options.source_path.as_deref())
                .unwrap_or("");
            path == expected_path
                && original == raw_line
                && options.source_sha256.as_deref() == Some(source_sha256)
        });
        if let Some(allowance) = allowed {
            let mut allowed_finding = finding.clone();
            allowed_finding.message = format!("理由を付けて残す: {}", allowance.reason);
            result.allowed.push(allowed_finding);
            result.allowed_terms.push(crate::AllowedTerm {
                term: allowance.term.trim().to_string(),
                rule: finding.rule_id.clone(),
                reason: allowance.reason.trim().to_string(),
            });
            continue;
        }
        let raw_line = text.lines().nth(finding.line.saturating_sub(1)).unwrap_or("").trim();
        let line_scoped_rule = !matches!(finding.rule_id.as_str(), "excess_bold" | "vague_ending" | "antithesis_repetition" | "connective_overuse" | "bold_label_list" | "excess_list");
        if line_scoped_rule && original_lines.as_ref().is_some_and(|lines| lines.contains(raw_line)) {
            let mut advisory = finding.clone();
            advisory.severity = "info".to_string();
            advisory.message = format!("原文のままの行。{}", advisory.message);
            result.advisory.push(advisory);
        } else {
            blocking.push(finding);
        }
    }
    result.blocking = blocking;

    result.blocking.sort_by_key(|item| item.line);
    result.advisory.sort_by_key(|item| item.line);
    result
}
