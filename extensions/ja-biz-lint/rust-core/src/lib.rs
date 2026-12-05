use lindera::dictionary::load_dictionary;
use lindera::mode::Mode;
use lindera::segmenter::Segmenter;
use serde::Serialize;
use std::borrow::Cow;
use std::collections::HashMap;

#[derive(Debug, Serialize)]
pub struct LintReport {
    pub naturalness_score: u8,
    pub summary: MetricsSummary,
    pub diagnostics: Vec<Diagnostic>,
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

#[derive(Debug, Serialize, Clone)]
pub struct Diagnostic {
    pub rule_id: String,
    pub severity: String,
    pub line: usize,
    pub column: usize,
    pub length: usize,
    pub message: String,
    pub suggestion: String,
    pub excerpt: String,
}

#[derive(Debug)]
struct Sentence {
    line: usize,
    column: usize,
    text: String,
    char_len: usize,
    tokens: Vec<TokenInfo>,
    ending: String,
}

#[derive(Debug)]
struct TokenInfo {
    surface: String,
    pos1: String,
    pos2: String,
    base: String,
}

pub fn analyze_text(text: &str) -> Result<LintReport, String> {
    let dictionary = load_dictionary("embedded://ipadic").map_err(|error| error.to_string())?;
    let segmenter = Segmenter::new(Mode::Normal, dictionary, None);
    let sentences = extract_sentences(text, &segmenter)?;
    let (summary, diagnostics) = analyze_business_japanese(&sentences);
    let penalty = diagnostics.iter().map(|diagnostic| if diagnostic.severity == "warning" { 7 } else { 3 }).sum::<u16>();

    Ok(LintReport {
        naturalness_score: 100_u16.saturating_sub(penalty) as u8,
        summary,
        diagnostics,
    })
}

fn extract_sentences(text: &str, segmenter: &Segmenter) -> Result<Vec<Sentence>, String> {
    let mut sentences = Vec::new();
    let mut in_code_block = false;

    for (line_index, raw_line) in text.lines().enumerate() {
        let trimmed = raw_line.trim();
        if trimmed.starts_with("```") {
            in_code_block = !in_code_block;
            continue;
        }
        if in_code_block || trimmed.is_empty() || trimmed.starts_with('#') || trimmed.starts_with('|') || trimmed.starts_with("---") {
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
                    text: sentence_text.to_string(),
                    char_len: sentence_text.chars().count(),
                    tokens,
                    ending,
                });
            }
            offset += part.chars().count();
        }
    }

    Ok(sentences)
}

fn analyze_business_japanese(sentences: &[Sentence]) -> (MetricsSummary, Vec<Diagnostic>) {
    let mut diagnostics = Vec::new();
    let total_sentences = sentences.len();
    let total_tokens = sentences.iter().map(|sentence| sentence.tokens.len()).sum::<usize>();
    let lengths = sentences.iter().map(|sentence| sentence.char_len as f64).collect::<Vec<_>>();
    let avg_sentence_chars = if total_sentences == 0 { 0.0 } else { lengths.iter().sum::<f64>() / total_sentences as f64 };
    let variance = if total_sentences == 0 { 0.0 } else {
        lengths.iter().map(|length| (length - avg_sentence_chars).powi(2)).sum::<f64>() / total_sentences as f64
    };
    let sentence_length_cv = if avg_sentence_chars > 0.0 { variance.sqrt() / avg_sentence_chars } else { 0.0 };

    for sentence in sentences.iter().filter(|sentence| sentence.char_len > 90) {
        diagnostics.push(diagnostic(sentence, "BIZ-01", "warning", sentence.char_len,
            format!("一文が長すぎます（{}文字 / 目安65文字以下）。", sentence.char_len),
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

fn classify_ending(tokens: &[TokenInfo]) -> String {
    let Some(last) = tokens.iter().filter(|token| token.pos1 != "記号").last() else {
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
        severity: severity.to_string(),
        line: sentence.line,
        column: sentence.column,
        length,
        message: message.into(),
        suggestion: suggestion.to_string(),
        excerpt: sentence.text.clone(),
    }
}

fn round(value: f64) -> f64 {
    (value * 1000.0).round() / 1000.0
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reports_long_sentences_and_preserves_location() {
        let text = format!("# 見出し\n\n{}。\n", "日本語の文章".repeat(18));
        let report = analyze_text(&text).unwrap();
        let diagnostic = report.diagnostics.iter().find(|item| item.rule_id == "BIZ-01").unwrap();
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
        assert!(report.diagnostics.iter().any(|item| item.rule_id == "BIZ-02"));
        assert!(report.diagnostics.iter().any(|item| item.rule_id == "BIZ-03"));
    }

    #[test]
    fn detects_long_subject_predicate_distance() {
        let middle = "顧客要件仕様確認項目".repeat(8);
        let report = analyze_text(&format!("担当者は、{middle}を確認します。")).unwrap();
        assert!(report.diagnostics.iter().any(|item| item.rule_id == "BIZ-04"));
    }

    #[test]
    fn detects_abstract_business_vocabulary() {
        let report = analyze_text("さらに、業務最適化推進実施課題抽出対応強化を行います。\n").unwrap();
        assert!(report.diagnostics.iter().any(|item| item.rule_id == "BIZ-05"));
        assert!(report.summary.sahen_noun_ratio > 0.0);
    }

    #[test]
    fn detects_passive_voice_concentration() {
        let report = analyze_text("報告書が作成される。資料が確認される。結果が共有される。対応が求められる。\n").unwrap();
        assert!(report.summary.passive_ratio > 0.15);
        assert!(report.diagnostics.iter().any(|item| item.rule_id == "BIZ-06"));
    }

    #[test]
    fn handles_empty_input_without_false_low_diversity() {
        let report = analyze_text("\n# 見出し\n").unwrap();
        assert_eq!(report.naturalness_score, 100);
        assert_eq!(report.summary.total_sentences, 0);
        assert!(report.diagnostics.is_empty());
    }
}
