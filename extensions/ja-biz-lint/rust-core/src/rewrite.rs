use regex::Regex;
use rmcp::{
    ErrorData as McpError,
    model::{CallToolResult, Content},
};
use serde::Serialize;
use std::collections::HashMap;

use crate::RewriteRequest;

#[derive(Debug, Serialize)]
struct RewriteReport {
    status: &'static str,
    summary: String,
    marker_changes: Vec<String>,
    lost_words: Vec<String>,
    new_words: Vec<String>,
    protected_changes: Vec<String>,
}

fn normalize(text: &str) -> String {
    text.replace("＊＊", "**")
        .replace('０', "0").replace('１', "1").replace('２', "2").replace('３', "3")
        .replace('４', "4").replace('５', "5").replace('６', "6").replace('７', "7")
        .replace('８', "8").replace('９', "9")
        .replace('Ａ', "A").replace('Ｂ', "B").replace('Ｃ', "C").replace('Ｄ', "D")
        .replace('Ｅ', "E").replace('Ｆ', "F").replace('Ｇ', "G").replace('Ｈ', "H")
        .replace('Ｉ', "I").replace('Ｊ', "J").replace('Ｋ', "K").replace('Ｌ', "L")
        .replace('Ｍ', "M").replace('Ｎ', "N").replace('Ｏ', "O").replace('Ｐ', "P")
        .replace('Ｑ', "Q").replace('Ｒ', "R").replace('Ｓ', "S").replace('Ｔ', "T")
        .replace('Ｕ', "U").replace('Ｖ', "V").replace('Ｗ', "W").replace('Ｘ', "X")
        .replace('Ｙ', "Y").replace('Ｚ', "Z")
}

fn short(text: &str) -> String {
    let mut chars = text.chars();
    let prefix = chars.by_ref().take(44).collect::<String>();
    if chars.next().is_some() { format!("{prefix}…") } else { prefix }
}

pub fn verify_request(request: RewriteRequest) -> Result<CallToolResult, McpError> {
    let protected_values = request.protected_values.unwrap_or_default();
    let original = match (request.original, request.original_path) {
        (Some(text), _) => text,
        (_, Some(path)) => crate::read_text_safe(&path)?,
        _ => return Err(McpError::invalid_params("original or original_path is required", None)),
    };
    let rewritten = match (request.rewritten, request.rewritten_path) {
        (Some(text), _) => text,
        (_, Some(path)) => crate::read_text_safe(&path)?,
        _ => return Err(McpError::invalid_params("rewritten or rewritten_path is required", None)),
    };

    if original.chars().count() > 30000 || rewritten.chars().count() > 30000 {
        let text = "未実施: 原文または書き換え後文が長すぎるため、意味差分を打ち切った。原文と本文を直接照合する。";
        let mut result = CallToolResult::success(vec![Content::text(text)]);
        result.is_error = Some(true);
        return Ok(result);
    }

    let old_normal = normalize(&original);
    let new_normal = normalize(&rewritten);
    let mut marker_changes = Vec::new();

    fn sentence_signatures(text: &str, pattern: &str) -> Vec<String> {
        let re = Regex::new(pattern).unwrap();
        let signatures = text
            .split(|character| matches!(character, '。' | '！' | '？' | '\n'))
            .filter(|sentence| !sentence.trim().is_empty())
            .map(|sentence| {
                re.find_iter(sentence)
                    .map(|matched| matched.as_str().to_string())
                    .collect::<Vec<_>>()
            })
            .collect::<Vec<_>>();
        signatures.iter().map(|values| values.join("|")).collect()
    }

    let marker_patterns = [
        ("数値", r"(?:\d+(?:\.\d+)*)"),
        ("日付", r"(?:\d{4}(?:年|[/\-])\d{1,2}(?:月|[/\-])\d{1,2}(?:日)?|\d{1,2}月\d{1,2}日)"),
        ("ID", r"(?:[A-Z]{1,5}-?[0-9]+|[A-Za-z][A-Za-z0-9_-]*-[0-9]+)"),
        ("否定", r"(?:ない|なく|ず|ません|できない|不[一-龯ぁ-んァ-ヴー]*)"),
        ("条件", r"(?:場合|なら|たら|ば|れば|条件)"),
    ];
    for (name, pattern) in marker_patterns {
        let old = sentence_signatures(&old_normal, pattern);
        let new = sentence_signatures(&new_normal, pattern);
        if old != new {
            marker_changes.push(format!("{name}: 元={:?}／後={:?}", old, new));
        }
    }

    let old_counts = sentence_signatures(&old_normal, r"(?:[一-龯々〆ヵヶ]{2,}|[ァ-ヴー]{2,}|[A-Za-z][A-Za-z0-9_.+#/-]*)")
        .into_iter().fold(HashMap::<String, usize>::new(), |mut counts, signature| { *counts.entry(signature).or_default() += 1; counts });
    let new_counts = sentence_signatures(&new_normal, r"(?:[一-龯々〆ヵヶ]{2,}|[ァ-ヴー]{2,}|[A-Za-z][A-Za-z0-9_.+#/-]*)")
        .into_iter().fold(HashMap::<String, usize>::new(), |mut counts, signature| { *counts.entry(signature).or_default() += 1; counts });
    let mut lost_words = old_counts.iter().filter(|(signature, count)| new_counts.get(*signature).copied().unwrap_or(0) < **count).map(|(signature, _)| signature.clone()).collect::<Vec<_>>();
    let mut new_words = new_counts.iter().filter(|(signature, count)| old_counts.get(*signature).copied().unwrap_or(0) < **count).map(|(signature, _)| signature.clone()).collect::<Vec<_>>();
    lost_words.sort();
    new_words.sort();

    let mut protected_changes = Vec::new();
    for protected in protected_values {
        let label = protected.label.trim();
        let value = normalize(protected.value.trim());
        if label.is_empty() || value.trim().is_empty() {
            return Err(McpError::invalid_params("protected_values の label と value は空にできない", None));
        }
        let old_count = old_normal.matches(&value).count();
        if old_count == 0 {
            return Err(McpError::invalid_params(format!("protected_values [{label}] の value が原文にない"), None));
        }
        let new_count = new_normal.matches(&value).count();
        if old_count != new_count {
            protected_changes.push(format!("{label}: 元={old_count}／後={new_count} [{value}]"));
        }
    }

    let meaningful = !marker_changes.is_empty() || !lost_words.is_empty() || !new_words.is_empty() || !protected_changes.is_empty();
    let status: &'static str = if meaningful { "reject" } else { "pass" };
    let mut lines = Vec::new();
    if meaningful {
        lines.push("■ 元の文と書き換え後の文に意味差の候補がある".to_string());
        lines.extend(marker_changes.iter().map(|item| format!("- {item}")));
        if !lost_words.is_empty() { lines.push(format!("■ 消えた語: {}", lost_words.join("、"))); }
        if !new_words.is_empty() { lines.push(format!("■ 元にない語: {}", new_words.join("、"))); }
        if !protected_changes.is_empty() { lines.push(format!("■ 保護値の変更: {}", protected_changes.join("、"))); }
    } else {
        lines.push("（意味差の候補なし）".to_string());
    }
    let summary = format!("status={status}\n{}", lines.join("\n"));
    let report = RewriteReport { status, summary: short(&summary), marker_changes, lost_words, new_words, protected_changes };
    let json = serde_json::to_string_pretty(&report).unwrap();
    let mut result = CallToolResult::success(vec![Content::text(json)]);
    if status == "reject" { result.is_error = Some(true); }
    Ok(result)
}
