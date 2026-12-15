use ja_biz_lint_core::{LintOptions, LintProfile, LintStatus, analyze_text_with_options};

fn report(text: &str, profile: LintProfile) -> ja_biz_lint_core::LintReport {
    analyze_text_with_options(
        text,
        &LintOptions {
            profile,
            ..LintOptions::default()
        },
    )
    .unwrap()
}

fn complete_structure(profile: &str) -> String {
    match profile {
        "proposal" => {
            "# 目的\n# 課題\n# 提案\n# 効果\n担当者は金曜までに設定を終える。".to_string()
        }
        "plan" => {
            "# 目的\n# 現状\n# 工程\n# 体制\n# リスク\n担当者は金曜までに設定を終える。".to_string()
        }
        "approval" => {
            "# 判断事項\n# 費用\n# 期限\n# リスク\n担当者は金曜までに設定を終える。".to_string()
        }
        "report" => {
            "# 概要\n# 結果\n# 課題\n# 次の対応\n担当者は金曜までに設定を終える。".to_string()
        }
        "presentation" => "# 結論\n担当者は金曜までに設定を終える。".to_string(),
        "minutes" => "# 開催日時\n# 議題\n# 決定事項\n# 担当と期限\n担当者は金曜までに設定を終える。".to_string(),
        "guide" => "# 目的\n# 手順\n# 注意事項\n担当者は金曜までに設定を終える。".to_string(),
        "manual" => "# 対象操作\n# 操作手順\n# 例外・エラー\n担当者は金曜までに設定を終える。".to_string(),
        "memo" => "# 主題\n# 主張\n# 根拠\n担当者は金曜までに設定を終える。".to_string(),
        "email" => "確認の結果、設定を更新した。金曜までにご回答ください。".to_string(),
        _ => unreachable!(),
    }
}

#[test]
fn all_document_purpose_profiles_are_selectable() {
    for (name, expected) in [
        ("proposal", LintProfile::Proposal),
        ("plan", LintProfile::Plan),
        ("approval", LintProfile::Approval),
        ("report", LintProfile::Report),
        ("presentation", LintProfile::Presentation),
        ("minutes", LintProfile::Minutes),
        ("guide", LintProfile::Guide),
        ("manual", LintProfile::Manual),
        ("memo", LintProfile::Memo),
        ("email", LintProfile::Email),
    ] {
        let profile: LintProfile = serde_json::from_value(serde_json::json!(name)).unwrap();
        assert_eq!(profile, expected, "{name}");
    }
}

#[test]
fn proposal_and_approval_require_evidence_as_blocking() {
    for (name, profile) in [
        ("proposal", LintProfile::Proposal),
        ("approval", LintProfile::Approval),
    ] {
        let report = report(&complete_structure(name), profile);
        assert_eq!(report.status, LintStatus::Reject, "{name}");
        assert!(
            report
                .blocking
                .iter()
                .any(|item| { item.rule_id == "PROFILE-EVIDENCE" && item.severity == "error" })
        );
    }
}

#[test]
fn document_type_profiles_require_their_core_structure() {
    for (name, profile) in [
        ("minutes", LintProfile::Minutes),
        ("guide", LintProfile::Guide),
        ("manual", LintProfile::Manual),
        ("memo", LintProfile::Memo),
    ] {
        let complete = report(&complete_structure(name), profile);
        assert!(!complete.blocking.iter().any(|item| item.rule_id == "PROFILE-STRUCTURE"), "{name}");

        let incomplete = report("本文です。", profile);
        assert_eq!(incomplete.status, LintStatus::Reject, "{name}");
        assert!(incomplete.blocking.iter().any(|item| item.rule_id == "PROFILE-STRUCTURE"), "{name}");
    }
}

#[test]
fn email_profile_uses_text_rules_without_forcing_a_template() {
    let report = report(&complete_structure("email"), LintProfile::Email);
    assert_eq!(report.status, LintStatus::Pass);
    assert!(!report.blocking.iter().chain(&report.advisory).any(|item| item.rule_id.starts_with("PROFILE-")));
}

#[test]
fn plan_report_and_presentation_keep_evidence_as_advisory() {
    for (name, profile) in [
        ("plan", LintProfile::Plan),
        ("report", LintProfile::Report),
        ("presentation", LintProfile::Presentation),
    ] {
        let report = report(&complete_structure(name), profile);
        assert_eq!(report.status, LintStatus::Pass, "{name}");
        assert!(
            report
                .advisory
                .iter()
                .any(|item| { item.rule_id == "PROFILE-EVIDENCE" && item.severity == "info" })
        );
    }
}

#[test]
fn explicit_profile_evidence_completes_the_quality_gate() {
    let source = format!(
        "{}\n# 根拠\n業務記録に基づく。",
        complete_structure("proposal")
    );
    let report = report(&source, LintProfile::Proposal);
    assert_eq!(report.status, LintStatus::Pass);
    assert!(
        !report
            .blocking
            .iter()
            .any(|item| item.rule_id.starts_with("PROFILE-"))
    );
}

#[test]
fn profile_rules_can_be_disabled_case_insensitively() {
    let options = LintOptions {
        profile: LintProfile::Proposal,
        disabled_rules: ["profile-structure", "profile-evidence"]
            .into_iter()
            .map(str::to_string)
            .collect(),
        ..LintOptions::default()
    };
    let report = analyze_text_with_options("担当者は金曜までに設定を終える。", &options).unwrap();
    assert_eq!(report.status, LintStatus::Pass);
    assert!(
        !report
            .blocking
            .iter()
            .chain(&report.advisory)
            .any(|item| item.rule_id.starts_with("PROFILE-"))
    );
}

#[test]
fn legacy_rules_are_also_disabled_case_insensitively() {
    let options = LintOptions {
        disabled_rules: ["biz-08"].into_iter().map(str::to_string).collect(),
        ..LintOptions::default()
    };
    let report = analyze_text_with_options(
        "この結果は妥当だと思われます。諸般の事情により延期するかもしれません。",
        &options,
    )
    .unwrap();
    assert!(
        !report
            .blocking
            .iter()
            .chain(&report.advisory)
            .any(|item| item.rule_id == "BIZ-08")
    );
}

#[test]
fn profile_structure_is_required_but_legacy_business_behavior_is_unchanged() {
    let profile_report = report("担当者は金曜までに設定を終える。", LintProfile::Proposal);
    assert_eq!(profile_report.status, LintStatus::Reject);
    assert!(
        profile_report
            .blocking
            .iter()
            .any(|item| item.rule_id == "PROFILE-STRUCTURE")
    );

    let legacy = report("担当者は金曜までに設定を終える。", LintProfile::Business);
    assert_eq!(legacy.status, LintStatus::Pass);
    assert!(
        !legacy
            .blocking
            .iter()
            .chain(&legacy.advisory)
            .any(|item| item.rule_id.starts_with("PROFILE-"))
    );
}
