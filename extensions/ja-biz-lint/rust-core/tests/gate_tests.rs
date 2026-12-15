use ja_biz_lint_core::{attach_baseline_diff, autofix_bold, analyze_text_with_options, vocabulary_counts, Allowance, LintOptions, LintStatus};

fn fixture(name: &str) -> String {
    std::fs::read_to_string(format!("{}/tests/fixtures/{name}", env!("CARGO_MANIFEST_DIR")).replace("\\", "/")).unwrap()
}

fn rules(text: &str, options: &LintOptions) -> Vec<String> {
    let report = analyze_text_with_options(text, options).unwrap();
    report.blocking.into_iter().map(|item| item.rule_id).collect()
}

fn write_vocabulary() -> (std::path::PathBuf, std::path::PathBuf) {
    let nonce = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos();
    let directory = std::env::temp_dir().join(format!("ja-biz-lint-{}-{nonce}", std::process::id()));
    std::fs::create_dir_all(&directory).unwrap();
    let path = directory.join("plain-japanese-rules.md");
    std::fs::write(&path, "| ビッグワード | 悪い例 | 深掘りの例 |\n| --- | --- | --- |\n| DX・デジタル化 | a | b |\n| 最適化 | a | b |\n\n| 使わない語 | 言い換え |\n| --- | --- |\n| アラインする | 認識を合わせる |\n| シームレスな | 一元化された |\n| 解き放つ | 引き出す |\n| 翻訳する（言語の翻訳でない文脈） | 具体化する |").unwrap();
    (directory, path)
}

fn vocabulary_options() -> LintOptions {
    let (_, path) = write_vocabulary();
    LintOptions { vocabulary_path: Some(path.to_string_lossy().into_owned()), ..LintOptions::default() }
}

#[test]
fn vocabulary_table_is_loaded_and_stems_are_removed() {
    let (directory, path) = write_vocabulary();
    let counts = vocabulary_counts(path.to_string_lossy().as_ref()).unwrap();
    assert_eq!(counts, (4, 1, 3));
    let _ = std::fs::remove_dir_all(directory);
}

#[test]
fn slide_preset_detects_slide_terms_without_duplicate_findings() {
    let options = LintOptions {
        vocabulary_preset: Some("slide-business-ja".to_string()),
        ..LintOptions::default()
    };
    let report = analyze_text_with_options(
        "API契約をシームレスにつなぎ、北極星へアラインします。",
        &options,
    ).unwrap();
    assert!(report.vocabulary_loaded);
    assert_eq!(
        report.blocking.iter().filter(|item| item.rule_id == "banned_term").count(),
        1
    );
    assert_eq!(
        report.advisory.iter().filter(|item| item.rule_id == "caution_term").count(),
        1
    );
}

#[test]
fn vocabulary_path_takes_precedence_over_preset() {
    let mut options = vocabulary_options();
    options.vocabulary_preset = Some("slide-business-ja".to_string());
    let report = analyze_text_with_options("担当者へアウトプットを渡します。", &options).unwrap();
    assert!(report.vocabulary_loaded);
    assert!(!report.blocking.iter().any(|item| item.rule_id == "banned_term"));
}

#[test]
fn natural_fixture_passes() {
    let report = analyze_text_with_options(&fixture("natural.md"), &LintOptions::default()).unwrap();
    assert_eq!(report.status, LintStatus::Pass);
}

#[test]
fn ai_smelly_fixture_is_rejected() {
    let report = analyze_text_with_options(&fixture("ai-smelly.md"), &LintOptions::default()).unwrap();
    assert_eq!(report.status, LintStatus::Reject);
}

#[test]
fn ai_pattern_cases_are_detected() {
    let text = fixture("ai-patterns.md");
    let cases = text.lines().enumerate().filter_map(|(index, line)| {
        if index >= 6 && !line.trim().is_empty() && !line.trim_start().starts_with('#') { Some(index + 1) } else { None }
    }).collect::<Vec<_>>();
    assert_eq!(cases.len(), 30);
    let report = analyze_text_with_options(&text, &LintOptions::default()).unwrap();
    let rejected: std::collections::HashSet<_> = report.blocking.iter().map(|item| item.line).collect();
    let missing: Vec<_> = cases.iter().filter(|line| !rejected.contains(line)).collect();
    let missing_text: Vec<_> = missing.iter().filter_map(|line| text.lines().nth(line.saturating_sub(1)).map(str::to_string)).collect();
    assert_eq!(missing.len(), 0, "未検出行: {missing:?} 本文: {missing_text:?}");
}

#[test]
fn article_classification_examples_are_detected_without_false_positives() {
    let classified = analyze_text_with_options(
        "ここで大事なのは、担当者を決めることです。\n\nベクトルが選好を運びます。\n\nこれは開かれた問いです。\n\n欠陥が掘り出されました。\n\nこの設定は破棄され続けていました。",
        &LintOptions::default(),
    ).unwrap();

    assert!(classified.blocking.iter().any(|item| item.rule_id == "filler_phrase" && item.line == 1));
    assert!(classified.blocking.iter().any(|item| item.rule_id == "metaphor_verb" && item.line == 3));
    assert!(classified.blocking.iter().any(|item| item.rule_id == "translationese" && item.line == 5));
    assert!(classified.blocking.iter().any(|item| item.rule_id == "metaphor_verb" && item.line == 7));
    assert!(classified.advisory.iter().any(|item| item.rule_id == "unsupported_assertion" && item.line == 9));

    for unsupported in [
        "日本では設定が破棄され続けていました。",
        "このエラーは毎日発生し続けています。",
    ] {
        let report = analyze_text_with_options(unsupported, &LintOptions::default()).unwrap();
        assert!(report.advisory.iter().any(|item| item.rule_id == "unsupported_assertion"), "{unsupported}");
    }

    for normal in [
        "担当者が荷物を倉庫へ運びます。",
        "担当者が会議を開きます。",
        "作業員が地面を掘ります。",
        "ログを破棄した期間は2026年1月から3月までです。",
    ] {
        let report = analyze_text_with_options(normal, &LintOptions::default()).unwrap();
        assert!(report.blocking.is_empty(), "{normal}");
        assert!(!report.advisory.iter().any(|item| item.rule_id == "unsupported_assertion"), "{normal}");
    }
}

#[test]
fn ai_like_types_are_blocked_line_by_line() {
    for (text, rule) in [
        ("関係部門とアラインしたうえで進めます。", "banned_term"),
        ("チームの力を解き放ちます。", "banned_term"),
        ("リソース配置を最適化します。", "big_word"),
        ("導入のメリットは次の3つあります。", "count_declaration"),
        ("以下の3つの観点から整理します。", "count_declaration"),
        ("本節では、移行手順の全体像について説明します。", "structure_announcement"),
        ("移行は段階的に進める——つまり、一度に切り替えない。", "dash_aside"),
        ("設定を変更することができます。", "translationese"),
        ("- 設定を変更することが可能です。", "translationese"),
        ("注意点は次のとおり:", "trailing_colon"),
        ("このように多角的に見ていきましょう。", "filler_phrase"),
        ("一概には言えません。", "hedge"),
        ("安全側に倒す判断をした。", "metaphor_verb"),
        ("対応が完了しました ✅", "emoji"),
        ("次の手順で設定を変更してください：", "trailing_colon"),
    ] {
        let options = vocabulary_options();
        assert!(rules(text, &options).contains(&rule.to_string()), "{text}: missing {rule}");
    }
}

#[test]
fn count_and_repetition_types_are_blocked() {
    assert!(rules("- **速度**: 速い。\n- **品質**: 高い。\n- **費用**: 安い。", &LintOptions::default()).contains(&"bold_label_list".to_string()));
    assert!(!rules("- **速度**: 速い。\n- **品質**: 高い。", &LintOptions::default()).contains(&"bold_label_list".to_string()));
    assert!(rules("運用負荷の軽減が期待されます。\n\n品質の向上にも寄与します。\n\n連携を強化します。", &LintOptions::default()).contains(&"vague_ending".to_string()));
    assert!(!rules("連携を強化します。\n\n担当者は田中さんである。", &LintOptions::default()).contains(&"vague_ending".to_string()));
    assert!(rules("変えるのは手段ではなく目的だ。\n\n必要なのは道具ではなく手順だ。\n\n問題は量ではなく質だ。", &LintOptions::default()).contains(&"antithesis_repetition".to_string()));
}

#[test]
fn nonblocking_cases_are_preserved() {
    let options = vocabulary_options();
    for text in [
        "「シームレス」という語は使わない。",
        "承認期間を5日から1日に短縮し、申請処理を最適化します。",
        "英語の原稿を日本語へ翻訳する。",
        "★は決定事項を示す。",
        "例:\n\n- 担当者は田中さんである。",
        "```\n設定を変更することができます。\n```",
        "<!-- 注意点は次のとおり: -->\n本文を書く。",
        "- 判定:\n  - 合格とする。",
        "| 項目 | 値 |\n| --- | --- |\n| 備考 | — |",
    ] {
        assert_eq!(rules(text, &options), vec![] as Vec<String>, "{text}");
    }
}

#[test]
fn structured_allowance_rejects_stale_source_hash() {
    let text = "関係部門とアラインしたうえで進めます。";
    let mut options = vocabulary_options();
    options.source_sha256 = Some("current".to_string());
    options.source_locations.insert(1, "slides.1.body.0".to_string());
    options.allow = vec![Allowance {
        term: "アライン".to_string(),
        reason: "原稿の固有仕様名".to_string(),
        path: Some("slides.1.body.0".to_string()),
        original: Some(text.to_string()),
        source_sha256: Some("stale".to_string()),
    }];
    let report = analyze_text_with_options(text, &options).unwrap();
    assert!(report.blocking.iter().any(|item| item.rule_id == "banned_term"));
    assert!(report.allowed_terms.is_empty());
}

#[test]
fn structured_allowance_accepts_only_an_exact_source_snapshot() {
    let text = "関係部門とアラインしたうえで進めます。";
    let mut options = vocabulary_options();
    options.source_sha256 = Some("current".to_string());
    options.source_locations.insert(1, "slides.1.body.0".to_string());
    options.allow = vec![Allowance {
        term: "アライン".to_string(),
        reason: "原稿の固有仕様名".to_string(),
        path: Some("slides.1.body.0".to_string()),
        original: Some(text.to_string()),
        source_sha256: Some("current".to_string()),
    }];
    let report = analyze_text_with_options(text, &options).unwrap();
    assert!(!report.blocking.iter().any(|item| item.rule_id == "banned_term"));
    assert_eq!(report.allowed_terms.len(), 1);

    options.allow[0].path = None;
    let report = analyze_text_with_options(text, &options).unwrap();
    assert!(report.blocking.iter().any(|item| item.rule_id == "banned_term"));
}

#[test]
fn original_and_allowance_behavior_is_preserved() {
    let text = "関係部門とアラインしたうえで進めます。\n\nチームの力を解き放ちます。";
    let mut options = vocabulary_options();
    options.original = Some("関係部門とアラインしたうえで進めます。".to_string());
    let original = analyze_text_with_options(text, &options).unwrap();
    assert_eq!(original.blocking.iter().map(|item| item.line).collect::<Vec<_>>(), vec![3]);

    let mut options = vocabulary_options();
    options.allow = vec![Allowance { term: "アライン".to_string(), reason: "製品名".to_string(), ..Allowance::default() }, Allowance { term: "解き放".to_string(), reason: "".to_string(), ..Allowance::default() }];
    let allowed = analyze_text_with_options(text, &options).unwrap();
    assert_eq!(allowed.blocking.iter().map(|item| item.line).collect::<Vec<_>>(), vec![3]);
    assert_eq!(allowed.allowed_terms.len(), 1);
    assert_eq!(allowed.allowed_terms[0].term, "アライン");
    assert_eq!(allowed.allowed_terms[0].reason, "製品名");
}

#[test]
fn allowance_does_not_mask_other_violations() {
    let allow = vec![Allowance { term: "製品ABC".to_string(), reason: "製品名".to_string(), ..Allowance::default() }, Allowance { term: "アライン".to_string(), reason: "製品名".to_string(), ..Allowance::default() }];
    let mut options = vocabulary_options();
    options.allow = allow.clone();
    assert_eq!(analyze_text_with_options("製品ABCは設定を変更することができます。", &options).unwrap().status, LintStatus::Reject);
    let result = analyze_text_with_options("アラインは設定を変更することができます。", &options).unwrap();
    assert_eq!(result.allowed_terms.iter().filter(|item| item.rule == "banned_term").count(), 1);
    assert!(result.blocking.iter().any(|item| item.rule_id == "translationese"));
    options.allow = vec![Allowance { term: "製品アライン".to_string(), reason: "製品名".to_string(), ..Allowance::default() }];
    assert_eq!(analyze_text_with_options("関係者とアラインする。", &options).unwrap().status, LintStatus::Reject);
    assert_eq!(analyze_text_with_options("製品アラインとアライン", &options).unwrap().status, LintStatus::Reject);
}

#[test]
fn reading_load_findings_are_advisory_only() {
    let text = concat!(
        "この設定を怠ると、負荷が増えないとは言えない。\n",
        "当該基盤運用管理責任者配置計画を確認する。\n",
        "本機能は、申請の受領、申請内容の検証、審査結果の登録、申請者への通知、審査履歴の保存を一連で実行します。"
    );
    let report = analyze_text_with_options(text, &LintOptions::default()).unwrap();
    assert_eq!(report.status, LintStatus::Pass);
    for rule in ["READ-01", "READ-02", "READ-03"] {
        assert!(report.advisory.iter().any(|item| item.rule_id == rule), "missing {rule}");
        assert!(!report.blocking.iter().any(|item| item.rule_id == rule), "blocking {rule}");
    }
}

#[test]
fn reading_load_excludes_normal_obligation_and_short_lists() {
    for text in [
        "利用前に確認しないといけない。",
        "期限までに申請しなければならない。",
        "入力、確認、保存の順に作業する。",
        "東京地方裁判所の記録を確認する。",
    ] {
        let report = analyze_text_with_options(text, &LintOptions::default()).unwrap();
        assert!(!report.blocking.iter().chain(&report.advisory).any(|item| item.rule_id.starts_with("READ-")), "{text}");
    }
}

#[test]
fn baseline_diff_classifies_resolved_new_and_persisting_findings() {
    let baseline = analyze_text_with_options(
        "設定を変更することができます。\n一概には言えません。",
        &LintOptions::default(),
    ).unwrap();
    let baseline_value = serde_json::to_value(&baseline).unwrap();
    let mut current = analyze_text_with_options(
        "設定は画面から変更できます。\n一概には言えません。\nここで大事なのは、担当者を決めることです。",
        &LintOptions::default(),
    ).unwrap();

    attach_baseline_diff(&mut current, &baseline_value).unwrap();
    let diff = current.diff.unwrap();
    assert!(diff.resolved.iter().any(|item| item.rule_id == "translationese"));
    assert!(diff.persisting.iter().any(|item| item.rule_id == "hedge"));
    assert!(diff.new.iter().any(|item| item.rule_id == "filler_phrase"));
}

#[test]
fn bold_autofix_preserves_text() {
    let options = vocabulary_options();
    assert!(rules("text**(word)**text", &options).contains(&"bold_not_rendered".to_string()));
    assert_eq!(autofix_bold("text**(word)**text"), ("text(**word**)text".to_string(), 1));
    assert_eq!(autofix_bold("設定は config に書く。"), ("設定は config に書く。".to_string(), 0));
}
