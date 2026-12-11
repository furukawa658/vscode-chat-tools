use crate::LintOptions;
use fancy_regex::Regex;
use std::env;
use std::fs;

#[derive(Debug, Default)]
pub struct Vocabulary {
    pub banned: Vec<(Regex, String)>,
    pub caution: Vec<(Regex, String)>,
    pub big_words: Vec<(Regex, String)>,
}

fn stem(term: &str) -> String {
    if let Some(stem) = term.strip_suffix("する") { stem.to_string() }
    else if let Some(stem) = term.strip_suffix('な') { stem.to_string() }
    else if term.chars().last().is_some_and(|character| matches!(character, 'う' | 'く' | 'ぐ' | 'す' | 'つ' | 'ぬ' | 'ぶ' | 'む' | 'る')) {
        term.chars().take(term.chars().count().saturating_sub(1)).collect()
    } else { term.to_string() }
}

fn term_pattern(term: &str) -> String {
    let escaped = regex::escape(term);
    if term.chars().all(|character| character.is_ascii_alphabetic()) {
        format!(r"(?<![A-Za-z]){escaped}(?![A-Za-z])")
    } else { escaped }
}

pub fn parse(markdown: &str) -> Option<Vocabulary> {
    let mut vocabulary = Vocabulary::default();
    let mut header: Option<String> = None;
    let literal_stems = ["翻訳", "風景", "地形", "食欲", "帯域幅", "デプロイ", "API契約", "破壊的", "デジタル化", "飛び込"];
    for line in markdown.lines() {
        if !line.starts_with('|') { header = None; continue; }
        let cells = line.trim_matches('|').split('|').map(str::trim).collect::<Vec<_>>();
        if header.is_none() { header = cells.first().map(|value| value.to_string()); continue; }
        if cells.first().is_some_and(|cell| cell.chars().all(|ch| ch.is_ascii_whitespace() || matches!(ch, '-' | ':'))) { continue; }
        let section = header.as_deref().unwrap_or("");
        if section == "使わない語" {
            let terms = cells.first().unwrap_or(&"").replace(['（', '）', '・', '、'], "|");
            let hint = format!("言い換え: {}", cells.get(1).unwrap_or(&""));
            for term in terms.split('|').map(str::trim).filter(|term| !term.is_empty()) {
                let term = stem(term);
                let pattern = term_pattern(&term);
                if let Ok(regex) = Regex::new(&pattern) {
                    if literal_stems.contains(&term.as_str()) {
                        vocabulary.caution.push((regex, "文字どおりの意味で使われる場合は、文脈を確認して残す".to_string()));
                    } else {
                        vocabulary.banned.push((regex, hint.clone()));
                    }
                }
            }
        } else if section == "ビッグワード" {
            for term in cells.first().unwrap_or(&"").replace("（", "|").replace("）", "|").split(['・', '、']).map(str::trim).filter(|term| !term.is_empty()) {
                let term = stem(term);
                let pattern = term_pattern(&term);
                if let Ok(regex) = Regex::new(&pattern) {
                    vocabulary.big_words.push((regex, "誰が何をどうするか、どの数値や状態が変わるかを書く".to_string()));
                }
            }
        }
    }
    Some(vocabulary)
}

pub fn load(options: &LintOptions) -> Option<Vocabulary> {
    let path = options.vocabulary_path.clone()
        .or_else(|| env::var("JA_BIZ_LINT_VOCABULARY").ok());
    if let Some(path) = path {
        return fs::read_to_string(path).ok().and_then(|text| parse(&text));
    }
    match options.vocabulary_preset.as_deref() {
        Some("slide-business-ja") => parse(include_str!("../../../presets/slide-business-ja.md")),
        Some(_) | None => None,
    }
}
