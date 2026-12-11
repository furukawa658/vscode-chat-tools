use crate::gate::mask::ScanLine;
use crate::gate::vocabulary::Vocabulary;
use crate::gate::{GateFinding, GateResult};
use crate::LintOptions;
use regex::Regex;
use std::sync::LazyLock;

static TRANSLATION: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(する)?こと(が|は)(でき|可能)").expect("translation regex"));
static STRUCTURE: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(以下|ここ|本章|本節|本稿|本記事|この(章|節|記事))(で|から)は.{0,40}(説明|解説|紹介|整理|概観|確認)(します|する|していきます|いきます|いく)").expect("structure regex"));
static COUNT: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(理由|ポイント|要点|観点|課題|方法|手順|ステップ|特徴|メリット|デメリット|利点|原則|柱|要素|視点|側面)(は|が|として).{0,20}[2-9２-９二三四五六七八九]つ|以下の[2-9２-９二三四五六七八九]つの(観点|視点|ポイント|理由|側面|軸|柱|ステップ)").expect("count regex"));
static VAGUE: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(が期待され|が求められ|にも?寄与し|にも?寄与する|を図り|を図る|に(繋|つな)がり|に(繋|つな)がる|を実現し|を実現する|を推進し|を推進する|を強化し|を強化する|に取り組み|に取り組んでいき)(ます|ています|ていきます|ている|ていく|です|である|となります|となる)?$").expect("vague regex"));
static ANTITHESIS: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"ではなく|だけでなく.{0,10}も").expect("antithesis regex"));
static LEADING: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"^(さらに|また|加えて|したがって|そのため|結果として|これにより|その結果|一方で?|つまり)、").expect("leading regex"));
static ABSTRACT_CARRY: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(ベクトル|情報|データ|メッセージ|意味|意図|選好|価値|知見).{0,20}(運ぶ|運び|運んで)").expect("abstract carry regex"));
static OPEN_QUESTION: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"開かれた(問い|課題|議論|可能性)").expect("open question regex"));
static ABSTRACT_DIG: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(欠陥|原因|問題|論点|事実).{0,12}(掘り出|発掘)").expect("abstract dig regex"));
static CONTINUED_ASSERTION: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"(破棄|無視|放置|却下|失敗|削除|発生)(され|し)?続けてい(た|る|ます|ました)").expect("continued assertion regex"));

fn finding(line: &ScanLine, rule_id: &str, code: &str, severity: &str, message: &str, suggestion: &str, excerpt: &str, do_not: &str) -> GateFinding {
    GateFinding {
        rule_id: rule_id.to_string(), code: code.to_string(), severity: severity.to_string(),
        line: line.no, column: 1, length: excerpt.chars().count(),
        message: message.to_string(), suggestion: suggestion.to_string(),
        excerpt: excerpt.chars().take(60).collect(), fix: None,
        do_not_fix_when: do_not.to_string(),
    }
}

fn push(result: &mut GateResult, finding: GateFinding) {
    let target = if finding.severity == "warning" { &mut result.blocking } else { &mut result.advisory };
    if !target.iter().any(|item| item.line == finding.line && item.rule_id == finding.rule_id && item.excerpt == finding.excerpt) {
        target.push(finding);
    }
}

fn is_emoji(character: char) -> bool {
    matches!(character as u32, 0x1f000..=0x1faff | 0x2600..=0x2604 | 0x2607..=0x27bf | 0x2300..=0x23ff | 0x2b50..=0x2b55)
}

fn has_evidence_marker(text: &str) -> bool {
    text.chars().any(|character| character.is_ascii_digit() || ('０'..='９').contains(&character))
        || ["ログ", "記録", "資料", "集計", "確認した", "によると", "調査結果"]
            .iter().any(|marker| text.contains(marker))
}

pub fn scan_line(line: &ScanLine, vocabulary: &Option<Vocabulary>, _options: &LintOptions, result: &mut GateResult) {
    let mut built_in_matches = Vec::new();
    let filler = ["と言えるでしょう", "と言えるだろう", "と言えます", "ということになるでしょう", "のではないでしょうか", "大切なのは", "ここで大事なのは", "ここで重要なのは", "ここで肝心なのは", "結論から言うと", "結論として", "いかがでしたか", "いかがでしょうか", "まとめると", "総じて", "非常に重要", "極めて重要", "言うまでもなく", "言うまでもありません", "まさしく", "それでは、", "このような中", "ここで注目したいのは", "見ていきましょう", "紹介していきます", "解説していきます", "深掘りしていきます", "個人差がありますが", "あくまで一例ですが", "について見ていく", "を探求する", "正直に言うと、", "に他なりません", "と言っても過言ではありません"];
    for phrase in filler {
        if line.text.contains(phrase) { push(result, finding(line, "filler_phrase", "B2", "warning", &format!("AI文体の型「{phrase}」を検出しました。"), "前置きや常套句を削り、本題から書く", &line.text, "原文の強さや意味を変える場合は元のまま残す")); }
    }
    let empty_words = ["正面から扱う", "正面から見る", "正面から書く", "正面から立てる", "正面から回収する", "核心的", "鍵となる", "根本的な", "多角的", "包括的", "総合的", "掘り下げる", "深掘りする", "言語化する", "手触り", "肌感", "温度感", "血の通った", "泥臭", "解像度", "腹落ち", "メンタルモデル", "本質的", "地に足のついた", "等身大", "意思決定OS", "土台", "羅針盤", "起爆剤", "触媒", "真理", "虚飾", "境地", "美学", "深淵", "冷徹", "禁欲的", "優美", "極致", "宿命", "価値を最大化", "車の両輪", "潤滑油", "精鋭", "豊富な実績", "万全の", "北極星", "レバレッジ"];
    for phrase in empty_words {
        if line.text.contains(phrase) {
            built_in_matches.push(phrase);
            push(result, finding(line, "empty_word", "D2", "warning", &format!("具体性のない語「{phrase}」を検出しました。"), "指している事実を書く。材料がなければ削る", &line.text, "定着した専門用語や原文の意図を変える表現の場合"));
        }
    }
    if line.text.contains("一概には言え") || line.text.contains("ケースバイケース")
        || line.text.contains("状況に応じて判断することが重要") {
        push(result, finding(line, "hedge", "A3", "warning", "結論を避ける表現を検出しました。", "結論と条件を書く", &line.text, "条件が本質的に複数あり、条件と結論を書く必要がある場合"));
    }
    if TRANSLATION.is_match(&line.text)
        || line.text.contains("することができます")
        || line.text.contains("することができる")
        || line.text.contains("することが可能") {
        push(result, finding(line, "translationese", "D1", "warning", "直訳調の型を検出しました。", "「〜できる」にする", &line.text, "固有の表現として残す場合"));
    }
    for phrase in ["地味に効か", "よく効か", "じわじわ効か", "データが壊れ", "仕様が壊れ", "設計が壊れ", "環境が壊れ", "ビルドが壊れ", "システムが壊れ", "秩序が壊れ", "静かに壊れ", "静かに落ち", "黙って無視", "黙って捨て", "側に倒す", "時間を溶か", "一つずつ潰", "議論が収斂", "前提が崩れ", "点と点を繋", "点と点をつな"] {
        if line.text.contains(phrase) { push(result, finding(line, "metaphor_verb", "D3", "warning", &format!("比喩的動詞「{phrase}」を検出しました。"), "ふだん使う動詞にする", &line.text, "比喩が意味を担う場合")); }
    }
    if ABSTRACT_CARRY.is_match(&line.text) || ABSTRACT_DIG.is_match(&line.text) {
        push(result, finding(line, "metaphor_verb", "D3", "warning", "抽象的な対象へ物理的な動詞を使っています。", "抽象的な対象がどう変わったかを具体的な動詞で書く", &line.text, "対象と動詞の組合せが専門用語として定着している場合"));
    }
    if OPEN_QUESTION.is_match(&line.text) {
        push(result, finding(line, "translationese", "D1", "warning", "英語表現を直訳した可能性がある語句を検出しました。", "未解決の問い、確認が必要な課題など、日本語で状態を書く", &line.text, "固有表現や引用として残す場合"));
    }
    if CONTINUED_ASSERTION.is_match(&line.text) && !has_evidence_marker(&line.text) {
        push(result, finding(line, "unsupported_assertion", "A3", "info", "確かめた範囲を示さず、継続を強く断定しています。", "確認した期間・対象・件数を示すか、その範囲まで弱める", &line.text, "直前の文または同じ段落に確認範囲と根拠が明記されている場合"));
    }
    if COUNT.is_match(&line.text) || line.text.contains("導入のメリットは次の") && line.text.contains("つ") {
        push(result, finding(line, "count_declaration", "E3", "warning", "項目数を宣言しています。", "数を宣言せず、項目をそのまま書く", &line.text, "項目数自体が読者に必要な情報の場合"));
    }
    if STRUCTURE.is_match(&line.text) {
        push(result, finding(line, "structure_announcement", "B2", "warning", "予告文を検出しました。", "予告の文を削り、内容から書く", &line.text, "章の案内として読者に必要な場合"));
    }
    if line.text.contains("——") || line.text.contains('―') || line.text.contains('—') {
        push(result, finding(line, "dash_aside", "E2", "warning", "ダッシュを検出しました。", "ダッシュを外し、地の文に組み込むか2文に分ける", &line.text, "表記上のダッシュが固有に必要な場合"));
    }
    if line.text.chars().any(is_emoji) || line.text.contains('✅') || line.text.contains('📌') {
        push(result, finding(line, "emoji", "E2", "warning", "絵文字を検出しました。", "絵文字を削る", &line.text, "絵文字自体がステータス記号として必要な場合"));
    }
    for phrase in ["アラインする", "アラインした", "アラインは", "アライン", "解き放つ", "解き放ち", "シームレスな", "ドライブする", "ペインポイント", "オポチュニティ", "ナビゲートする", "レバレッジをかける"] {
        if line.text.contains(phrase) {
            built_in_matches.push(phrase);
            push(result, finding(line, "banned_term", "D2", "warning", "使わない語を検出しました。", "文脈に合う日本語の語に置き換える", &line.text, "固有名詞・製品名・規格名・引用として残す語はallowで理由を付ける"));
        }
    }
    for phrase in ["シナジー", "イノベーション", "エコシステム", "コアコンピタンス", "付加価値", "パラダイムシフト", "最適化"] {
        if line.text.contains(phrase) {
            built_in_matches.push(phrase);
            if !line.text.chars().any(|ch| ch.is_ascii_digit() || ('０'..='９').contains(&ch)) { push(result, finding(line, "big_word", "A5", "warning", "具体化されていないビッグワードを検出しました。", "誰が何をどうするか、どの数値や状態が変わるかを書く", &line.text, "定義や一般論として使う場合")); }
        }
    }
    if line.kind != "table" && (line.text.ends_with(':') || line.text.ends_with('：')) {
        let severity = if line.kind == "list" || line.text.chars().count() <= 8 { "info" } else { "warning" };
        push(result, finding(line, "trailing_colon", "E2", severity, "行末のコロンを検出しました。", "句点で終えるか、前置きを削る", &line.text, "ラベルと値をつなぐコロンは残す"));
    }
    if let Some(vocabulary) = vocabulary {
        let is_builtin_match = |regex: &fancy_regex::Regex| built_in_matches.iter().any(|term| regex.is_match(term).unwrap_or(false));
        for (regex, hint) in &vocabulary.banned {
            if regex.is_match(&line.text).unwrap_or(false) && !is_builtin_match(regex) { push(result, finding(line, "banned_term", "D2", "warning", "使わない語を検出しました。", hint, &line.text, "固有名詞・製品名・規格名・引用として残す語はallowで理由を付ける")); }
        }
        for (regex, hint) in &vocabulary.caution {
            if regex.is_match(&line.text).unwrap_or(false) && !is_builtin_match(regex) { push(result, finding(line, "caution_term", "D2", "info", "文脈によっては使える語を検出しました。", hint, &line.text, "文脈を確認できている場合")); }
        }
        for (regex, hint) in &vocabulary.big_words {
            if regex.is_match(&line.text).unwrap_or(false) && !is_builtin_match(regex) && !line.text.chars().any(|ch| ch.is_ascii_digit() || ('０'..='９').contains(&ch)) { push(result, finding(line, "big_word", "A5", "warning", "具体化されていないビッグワードを検出しました。", hint, &line.text, "定義や一般論として使う場合")); }
        }
    }
    for (phrase, rule, code, suggestion) in [("重要なのは", "weak_signal", "D2", "前置きや飾りなら削る。意味を担っていれば残す"), ("という点で", "translationese", "D1", "人や状況を主語にし、動詞を日本語の形に戻す"), ("場合による", "hedge", "A3", "条件と結論を書く"), ("した瞬間", "metaphor_verb", "D3", "「〜すると」「〜したとき」を検討する"), ("劇的に", "empty_word", "D2", "数値や比較がなければ削る"), ("画期的", "empty_word", "D2", "数値や比較がなければ削る")] {
        if line.text.contains(phrase) { push(result, finding(line, rule, code, "info", &format!("助言対象の表現「{phrase}」を検出しました。"), suggestion, &line.text, "読み手が困らない箇所")); }
    }
    if line.kind != "heading" && line.kind != "table" {
        for connective in ["さらに、", "また、", "加えて、", "したがって、", "そのため、", "結果として、", "これにより、", "その結果、", "一方で、", "つまり、"] {
            if line.text.starts_with(connective) { push(result, finding(line, "connective_overuse", "B5", "info", "文頭の接続詞を検出しました。", "前後の関係が読める箇所では削る", &line.text, "関係を確定できない場合や留保を運ぶ場合")); }
        }
    }
}

pub fn scan_document(text: &str, lines: &[ScanLine], result: &mut GateResult) {
    for finding in crate::gate::bold::findings(text) { push(result, finding); }

    let labels: Vec<_> = lines.iter().filter(|line| line.kind == "list" && line.raw.contains("**") && (line.raw.contains(':') || line.raw.contains('：'))).collect();
    if labels.len() >= 3 {
        for line in labels { push(result, finding(line, "bold_label_list", "E3", "warning", "太字ラベルの箇条書きが3行以上あります。", "表にするか、文で書く", &line.raw, "ラベル一覧として定型様式の場合")); }
    }

    let nonspace_chars = text.chars().filter(|ch| !ch.is_whitespace()).count();
    if nonspace_chars > 300 {
        let bold = text.matches("**").count() / 2;
        let per1000 = bold as f64 / nonspace_chars as f64 * 1000.0;
        if per1000 > 3.0 {
            if let Some(line) = lines.first() { push(result, finding(line, "excess_bold", "E1", if per1000 > 5.0 { "warning" } else { "info" }, &format!("太字が多い状態です（{bold}個 / {nonspace_chars}字）。"), "太字を要点だけに絞る", &line.text, "プレーンテキストとして表示される文書の場合")); }
        }
        let lists = lines.iter().filter(|line| line.kind == "list").count();
        if !lines.is_empty() && lists as f64 / lines.len() as f64 > 0.25 {
            if let Some(line) = lines.first() { push(result, finding(line, "excess_list", "B4", "info", "箇条書きが文書内で占める比率が高いです。", "因果や判断の説明は文で書く", &line.text, "並列項目を示す一覧の場合")); }
        }
    }

    let mut sentences: Vec<(usize, String, String)> = Vec::new();
    for line in lines.iter().filter(|line| line.kind == "prose" || line.kind == "list") {
        let stripped = line.text.trim().strip_prefix("- ").or_else(|| line.text.trim().strip_prefix("* ")).or_else(|| line.text.trim().strip_prefix("+ ")).unwrap_or(line.text.trim());
        for piece in stripped.split_inclusive(['。', '！', '？', '.', '!', '?']) {
            let text = piece.trim();
            let bare = text.trim_end_matches(['。', '！', '？', '.', '!', '?', ' ']).trim().to_string();
            if text.chars().count() > 3 { sentences.push((line.no, text.to_string(), bare)); }
        }
    }
    if !sentences.is_empty() {
        let vague_count = sentences.iter().filter(|(_, value, bare)| {
            VAGUE.is_match(bare)
                || value.contains("が期待されます")
                || value.contains("にも寄与します")
                || value.contains("を強化します")
                || value.contains("を図ります")
        }).count();
        if vague_count >= 3 && vague_count as f64 / sentences.len() as f64 >= 0.1 {
            for (line, value, _bare) in sentences.iter().filter(|(_, value, bare)| {
                VAGUE.is_match(bare)
                    || value.contains("が期待されます")
                    || value.contains("にも寄与します")
                    || value.contains("を強化します")
                    || value.contains("を図ります")
            }) {
                push(result, finding(&ScanLine { no: *line, raw: String::new(), text: value.clone(), kind: "prose".to_string() }, "vague_ending", "A5", "warning", &format!("中身を示さない文末が{vague_count}文ある。"), "誰が何をするか、どの数値や状態が変わるかを書く", value, "定義や一般論として役割がある段落"));
            }
        }
        let contrasts: Vec<_> = sentences.iter().filter(|(_, value, _)| ANTITHESIS.is_match(value)).collect();
        if contrasts.len() >= 3 && contrasts.len() as f64 / sentences.len() as f64 >= 0.05 {
            if let Some((line, _, _)) = contrasts.first() { push(result, finding(&ScanLine { no: *line, raw: String::new(), text: String::new(), kind: "prose".to_string() }, "antithesis_repetition", "E3", "warning", &format!("「AではなくB」型が{}文ある。", contrasts.len()), "誤解を正している1か所だけ対比を残し、他は肯定文にする", &text.chars().take(60).collect::<String>(), "否定が意味や比重を担っている場合")); }
        }
        let connectives: Vec<_> = sentences.iter().filter(|(_, value, _)| LEADING.is_match(value)).collect();
        if connectives.len() >= 4 && connectives.len() as f64 / sentences.len() as f64 >= 0.3 {
            if let Some((line, _, _)) = connectives.first() { push(result, finding(&ScanLine { no: *line, raw: String::new(), text: String::new(), kind: "prose".to_string() }, "connective_overuse", "B5", "warning", &format!("文頭の接続詞が{}文ある。", connectives.len()), "前後の関係が読める箇所は削る", &text.chars().take(60).collect::<String>(), "関係を確定できない場合や留保を運ぶ場合")); }
        }
    }

    let mut previous = String::new();
    let mut run = 0usize;
    for line in lines.iter().filter(|line| line.kind == "prose") {
        let bare = line.text.trim_end_matches(['。', '！', '？', '.', '!', '?', ' ']);
        let ending = ["です", "ます", "でした", "ました", "である", "だ", "だろう"].iter().find(|suffix| bare.ends_with(**suffix)).copied().unwrap_or("");
        run = if !ending.is_empty() && ending == previous { run + 1 } else { 1 };
        if run == 3 { push(result, finding(line, "sentence_end_repetition", "C8", "info", &format!("文末「{ending}」が3文続く。"), "連続している箇所だけ文長と文末を変える", &line.text, "立場を表す文末を統一する必要がある場合")); }
        previous = ending.to_string();
    }
}
