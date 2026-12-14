use regex::Regex;
use serde::Serialize;
use std::collections::{BTreeSet, HashSet};
use std::sync::OnceLock;

#[derive(Debug, Clone)]
pub struct CorpusDocument {
    pub id: String,
    pub format: String,
    pub text: String,
}

#[derive(Debug, Clone)]
pub struct CorpusTerm {
    pub preferred: String,
    pub variants: Vec<String>,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct CorpusOccurrence {
    pub document: String,
    pub line: usize,
    pub raw: String,
    pub normalized: String,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct CorpusFinding {
    pub classification: String,
    pub category: String,
    pub relation: String,
    pub key: String,
    pub message: String,
    pub occurrences: Vec<CorpusOccurrence>,
    pub missing_documents: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct CorpusReport {
    pub status: String,
    pub document_count: usize,
    pub formats: Vec<String>,
    pub findings: Vec<CorpusFinding>,
    pub limitations: Vec<String>,
}

#[derive(Debug, Clone, Copy)]
struct FieldSpec {
    key: &'static str,
    aliases: &'static [&'static str],
    category: &'static str,
}

const FIELD_SPECS: &[FieldSpec] = &[
    FieldSpec {
        key: "期限",
        aliases: &["期限", "期日"],
        category: "date",
    },
    FieldSpec {
        key: "ページ参照",
        aliases: &["ページ参照", "ページ番号", "ページ"],
        category: "reference",
    },
    FieldSpec {
        key: "マイルストーン",
        aliases: &["マイルストーン", "milestone"],
        category: "reference",
    },
    FieldSpec {
        key: "営業日",
        aliases: &["営業日"],
        category: "number",
    },
    FieldSpec {
        key: "状態",
        aliases: &["状態ラベル", "状態"],
        category: "state",
    },
    FieldSpec {
        key: "予算",
        aliases: &["予算"],
        category: "number",
    },
    FieldSpec {
        key: "費用",
        aliases: &["費用", "金額"],
        category: "number",
    },
    FieldSpec {
        key: "工数",
        aliases: &["工数"],
        category: "number",
    },
    FieldSpec {
        key: "件数",
        aliases: &["件数"],
        category: "number",
    },
];

fn iso_date_regex() -> &'static Regex {
    static REGEX: OnceLock<Regex> = OnceLock::new();
    REGEX.get_or_init(|| Regex::new(r"([0-9]{4})[-/]([0-9]{1,2})[-/]([0-9]{1,2})").unwrap())
}

fn japanese_date_regex() -> &'static Regex {
    static REGEX: OnceLock<Regex> = OnceLock::new();
    REGEX.get_or_init(|| Regex::new(r"([0-9]{4})年\s*([0-9]{1,2})月\s*([0-9]{1,2})日").unwrap())
}

fn day_first_date_regex() -> &'static Regex {
    static REGEX: OnceLock<Regex> = OnceLock::new();
    REGEX.get_or_init(|| Regex::new(r"([0-9]{1,2})/([0-9]{1,2})/([0-9]{4})").unwrap())
}

fn number_regex() -> &'static Regex {
    static REGEX: OnceLock<Regex> = OnceLock::new();
    REGEX.get_or_init(|| {
        Regex::new(r"[0-9０-９][0-9０-９,，.]*(?:\s*(?:万円|円|人日|営業日|か月|ヶ月|時間|分|日|件|%|％))?").unwrap()
    })
}

fn business_days_regex() -> &'static Regex {
    static REGEX: OnceLock<Regex> = OnceLock::new();
    REGEX.get_or_init(|| Regex::new(r"([0-9０-９]+)\s*営業日").unwrap())
}

fn page_regex() -> &'static Regex {
    static REGEX: OnceLock<Regex> = OnceLock::new();
    REGEX.get_or_init(|| Regex::new(r"(?i)(?:p\.?\s*)?([0-9]+)\s*(?:頁|ページ)").unwrap())
}

fn ascii_page_regex() -> &'static Regex {
    static REGEX: OnceLock<Regex> = OnceLock::new();
    REGEX.get_or_init(|| Regex::new(r"(?i)p\.?\s*([0-9]+)").unwrap())
}

fn milestone_regex() -> &'static Regex {
    static REGEX: OnceLock<Regex> = OnceLock::new();
    REGEX.get_or_init(|| Regex::new(r"(?i)M\s*([0-9０-９]+)").unwrap())
}

fn normalize_digits(value: &str) -> String {
    value
        .chars()
        .filter_map(|character| match character {
            '０'..='９' => char::from_u32('0' as u32 + character as u32 - '０' as u32),
            '，' => Some(','),
            '．' => Some('.'),
            '％' => Some('%'),
            value if value.is_whitespace() || value == ',' => None,
            _ => Some(character),
        })
        .collect::<String>()
        .trim_end_matches(['.', ','])
        .to_string()
}

fn canonical_date(year: u16, month: u8, day: u8) -> Option<String> {
    let days_in_month = match month {
        1 | 3 | 5 | 7 | 8 | 10 | 12 => 31,
        4 | 6 | 9 | 11 => 30,
        2 if year % 400 == 0 || (year % 4 == 0 && year % 100 != 0) => 29,
        2 => 28,
        _ => return None,
    };
    if day == 0 || day > days_in_month {
        return None;
    }
    Some(format!("{year:04}-{month:02}-{day:02}"))
}

fn normalize_date(value: &str) -> Option<String> {
    if let Some(captures) = iso_date_regex()
        .captures(value)
        .or_else(|| japanese_date_regex().captures(value))
    {
        return canonical_date(
            captures[1].parse::<u16>().ok()?,
            captures[2].parse::<u8>().ok()?,
            captures[3].parse::<u8>().ok()?,
        );
    }
    let captures = day_first_date_regex().captures(value)?;
    canonical_date(
        captures[3].parse::<u16>().ok()?,
        captures[2].parse::<u8>().ok()?,
        captures[1].parse::<u8>().ok()?,
    )
}

fn tail_after_alias(value: &str, aliases: &[&str]) -> String {
    aliases
        .iter()
        .filter_map(|alias| value.find(alias).map(|index| (*alias, index)))
        .max_by_key(|(alias, _)| alias.len())
        .map(|(alias, index)| {
            value[index + alias.len()..]
                .trim_matches(|character: char| {
                    character.is_whitespace()
                        || matches!(
                            character,
                            ':' | '：' | '=' | 'は' | 'が' | '「' | '」' | '"' | '\'' | '[' | ']'
                        )
                })
                .to_string()
        })
        .unwrap_or_else(|| value.trim().to_string())
}

fn format_decimal(value: f64) -> String {
    if value.fract().abs() < f64::EPSILON {
        format!("{value:.0}")
    } else {
        format!("{value:.6}")
            .trim_end_matches('0')
            .trim_end_matches('.')
            .to_string()
    }
}

fn normalize_number(value: &str) -> Option<String> {
    let normalized = normalize_digits(value);
    if let Some(number) = normalized.strip_suffix("万円") {
        return Some(format!(
            "{}円",
            format_decimal(number.parse::<f64>().ok()? * 10_000.0)
        ));
    }
    if let Some(number) = normalized.strip_suffix("円") {
        return Some(format!("{}円", format_decimal(number.parse::<f64>().ok()?)));
    }
    for (source, target) in [("か月", "か月"), ("ヶ月", "か月")] {
        if let Some(number) = normalized.strip_suffix(source) {
            return Some(format!(
                "{}{target}",
                format_decimal(number.parse::<f64>().ok()?)
            ));
        }
    }
    Some(normalized)
}

fn normalize_field(spec: FieldSpec, line: &str) -> Option<String> {
    match spec.category {
        "date" => normalize_date(line),
        "state" => {
            let state = tail_after_alias(line, spec.aliases)
                .trim_start_matches(['は', 'が'])
                .split(['、', '，', ',', '。', '.'])
                .next()
                .unwrap_or_default()
                .split_whitespace()
                .collect::<String>();
            (!state.is_empty()).then_some(state)
        }
        _ if spec.key == "営業日" => business_days_regex()
            .captures(line)
            .map(|captures| format!("{}営業日", normalize_digits(&captures[1]))),
        _ if spec.key == "ページ参照" => page_regex()
            .captures(line)
            .or_else(|| ascii_page_regex().captures(line))
            .map(|captures| format!("p.{}", &captures[1])),
        _ if spec.key == "マイルストーン" => milestone_regex()
            .captures(line)
            .map(|captures| format!("M{}", normalize_digits(&captures[1])))
            .or_else(|| {
                let tail = tail_after_alias(line, spec.aliases);
                let matched = number_regex().find(&tail)?;
                let digits: String = matched
                    .as_str()
                    .chars()
                    .take_while(|character| {
                        character.is_ascii_digit() || matches!(character, '０'..='９')
                    })
                    .collect();
                (matched.start() == 0 && !digits.is_empty())
                    .then(|| format!("M{}", normalize_digits(&digits)))
            }),
        _ => {
            let tail = tail_after_alias(line, spec.aliases);
            number_regex()
                .find(&tail)
                .and_then(|matched| normalize_number(matched.as_str()))
        }
    }
}

fn occurrences(documents: &[CorpusDocument]) -> Vec<(FieldSpec, CorpusOccurrence)> {
    let mut output = Vec::new();
    for document in documents {
        for (index, raw) in document.text.lines().enumerate() {
            let line = raw.trim();
            for spec in FIELD_SPECS {
                if !spec.aliases.iter().any(|alias| line.contains(alias)) {
                    continue;
                }
                let Some(normalized) = normalize_field(*spec, line) else {
                    continue;
                };
                output.push((
                    *spec,
                    CorpusOccurrence {
                        document: document.id.clone(),
                        line: index + 1,
                        raw: line.to_string(),
                        normalized,
                    },
                ));
            }
        }
    }
    output
}

fn distinct_values(values: impl IntoIterator<Item = CorpusOccurrence>) -> BTreeSet<String> {
    values.into_iter().map(|value| value.normalized).collect()
}

fn term_findings(documents: &[CorpusDocument], terms: &[CorpusTerm]) -> Vec<CorpusFinding> {
    let mut findings = Vec::new();
    for term in terms {
        let forms: Vec<String> = std::iter::once(term.preferred.clone())
            .chain(term.variants.clone())
            .collect();
        let mut occurrences = Vec::new();
        for document in documents {
            for (index, line) in document.text.lines().enumerate() {
                for form in &forms {
                    if line.contains(form) {
                        occurrences.push(CorpusOccurrence {
                            document: document.id.clone(),
                            line: index + 1,
                            raw: line.trim().to_string(),
                            normalized: form.clone(),
                        });
                    }
                }
            }
        }
        let used_forms: BTreeSet<String> = occurrences
            .iter()
            .map(|occurrence| occurrence.normalized.clone())
            .collect();
        if used_forms.len() < 2 {
            continue;
        }
        let document_count = occurrences
            .iter()
            .map(|occurrence| occurrence.document.as_str())
            .collect::<HashSet<_>>()
            .len();
        findings.push(CorpusFinding {
            classification: "confirmed".to_string(),
            category: "term".to_string(),
            relation: if document_count > 1 {
                "cross-file"
            } else {
                "within-document"
            }
            .to_string(),
            key: term.preferred.clone(),
            message: format!(
                "同じ概念に複数の用語が使われている: {}",
                used_forms.into_iter().collect::<Vec<_>>().join(", ")
            ),
            occurrences,
            missing_documents: Vec::new(),
        });
    }
    findings
}

fn field_findings(
    documents: &[CorpusDocument],
    records: &[(FieldSpec, CorpusOccurrence)],
) -> Vec<CorpusFinding> {
    let mut findings = Vec::new();
    for spec in FIELD_SPECS {
        let related: Vec<&CorpusOccurrence> = records
            .iter()
            .filter_map(|(field, occurrence)| (field.key == spec.key).then_some(occurrence))
            .collect();
        if related.is_empty() {
            continue;
        }

        for document in documents {
            let local: Vec<CorpusOccurrence> = related
                .iter()
                .filter(|occurrence| occurrence.document == document.id)
                .map(|occurrence| (*occurrence).clone())
                .collect();
            let values = distinct_values(local.clone());
            if values.len() > 1 {
                findings.push(CorpusFinding {
                    classification: "candidate".to_string(),
                    category: spec.category.to_string(),
                    relation: "within-document".to_string(),
                    key: spec.key.to_string(),
                    message: format!(
                        "{}に複数の値がある: {}",
                        spec.key,
                        values.into_iter().collect::<Vec<_>>().join(", ")
                    ),
                    occurrences: local,
                    missing_documents: Vec::new(),
                });
            }
        }

        let all_documents: BTreeSet<&str> = related
            .iter()
            .map(|occurrence| occurrence.document.as_str())
            .collect();
        let values = distinct_values(related.iter().map(|occurrence| (*occurrence).clone()));
        if all_documents.len() > 1 && values.len() > 1 {
            findings.push(CorpusFinding {
                classification: "candidate".to_string(),
                category: spec.category.to_string(),
                relation: "cross-file".to_string(),
                key: spec.key.to_string(),
                message: format!(
                    "文書間で{}が異なる: {}",
                    spec.key,
                    values.into_iter().collect::<Vec<_>>().join(", ")
                ),
                occurrences: related.into_iter().cloned().collect(),
                missing_documents: Vec::new(),
            });
        }

        if documents.len() > 1 && all_documents.len() < documents.len() {
            let missing_documents = documents
                .iter()
                .filter(|document| !all_documents.contains(document.id.as_str()))
                .map(|document| document.id.clone())
                .collect::<Vec<_>>();
            findings.push(CorpusFinding {
                classification: "candidate".to_string(),
                category: "missing".to_string(),
                relation: "cross-file".to_string(),
                key: spec.key.to_string(),
                message: format!("{}が一部の文書にない", spec.key),
                occurrences: records
                    .iter()
                    .filter_map(|(field, occurrence)| {
                        (field.key == spec.key).then_some(occurrence.clone())
                    })
                    .collect(),
                missing_documents,
            });
        }
    }
    findings
}

pub fn lint_corpus_documents(documents: &[CorpusDocument], terms: &[CorpusTerm]) -> CorpusReport {
    let records = occurrences(documents);
    let mut findings = term_findings(documents, terms);
    findings.extend(field_findings(documents, &records));
    let mut formats = documents
        .iter()
        .map(|document| document.format.clone())
        .collect::<BTreeSet<_>>()
        .into_iter()
        .collect::<Vec<_>>();
    formats.sort();
    CorpusReport {
        status: if findings.is_empty() {
            "passed"
        } else {
            "review"
        }
        .to_string(),
        document_count: documents.len(),
        formats,
        findings,
        limitations: vec![
            "候補のうち業務上正しい値や承認済み値は自動決定しない。".to_string(),
            "同名キーの値差は文脈上同じ意味とは限らないため候補として返す。".to_string(),
            "PPTXは表示本文だけを比較し、画像内文字や図形構造は対象外とする。".to_string(),
        ],
    }
}
