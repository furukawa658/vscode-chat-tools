use ja_biz_lint_core::{lint_storyline_text, pptx_storyline_design};
use std::io::Write;

fn pptx(entries: &[(&str, &str)]) -> Vec<u8> {
    let mut cursor = std::io::Cursor::new(Vec::new());
    {
        let mut writer = zip::ZipWriter::new(&mut cursor);
        for (name, content) in entries {
            writer
                .start_file(*name, zip::write::SimpleFileOptions::default())
                .unwrap();
            writer.write_all(content.as_bytes()).unwrap();
        }
        writer.finish().unwrap();
    }
    cursor.into_inner()
}

#[test]
fn explanation_storyline_with_fact_evidence_passes() {
    let source = r#"
meta:
  title: 利用開始手順
  doc_type: explanation
  internal: true
  audience: 利用者
  purpose: 利用開始日を決める
  approved: true
claims:
  - id: P1
    section: purpose
    placement: main
    lead: 利用者は金曜までに初期設定を完了する。
    logic: 週末前に設定を終える必要がある。
    evidence: ["設定手順書1節"]
    sources: ["利用手順書 p.1"]
    kind: fact
"#;

    let report = lint_storyline_text(source, None).unwrap();
    assert_eq!(report.status, "passed");
    assert!(report.errors.is_empty());
    assert_eq!(report.story.len(), 1);
}

#[test]
fn plan_without_required_sections_and_decider_fails() {
    let source = r#"
meta:
  title: 計画
  doc_type: plan
  internal: false
  audience: 管理職
  purpose: 予算を決める
  approved: false
claims:
  - id: P1
    section: purpose
    placement: main
    lead: 管理職が予算を決める。
    kind: unconfirmed
"#;

    let report = lint_storyline_text(source, None).unwrap();
    assert_eq!(report.status, "failed");
    assert!(
        report
            .errors
            .iter()
            .any(|item| item.contains("sections.current-issues"))
    );
    assert!(report.errors.iter().any(|item| item.contains("decider")));
    assert!(
        report
            .warnings
            .iter()
            .any(|item| item.contains("meta.approved"))
    );
}

#[test]
fn unknown_calculation_and_input_are_rejected() {
    let source = r#"
meta:
  title: 計算
  doc_type: explanation
  internal: false
  audience: 管理職
  purpose: 工数を決める
  approved: true
claims:
  - id: C1
    section: purpose
    placement: main
    lead: 工数は10人日にする。
    logic: 2人が5日作業する。
    kind: calc
    calc: CALC1
calculations:
  - id: CALC1
    label: 工数
    formula: people * days
    inputs:
      people: { value: 2, source: 計画表 }
    unit: 人日
    digits: 0
"#;

    let report = lint_storyline_text(source, None).unwrap();
    assert_eq!(report.status, "failed");
    assert!(report.errors.iter().any(|item| item.contains("days")));
}

#[test]
fn slide_reference_example_matches_the_rust_checker() {
    let source = include_str!("../../../../../.github/skills/slide/examples/storyline-good.yaml");
    let report = lint_storyline_text(source, None).unwrap();
    assert_eq!(report.status, "passed", "errors: {:?}", report.errors);
    assert!(report.errors.is_empty(), "errors: {:?}", report.errors);
    assert_eq!(
        report
            .calculations
            .iter()
            .map(|item| item.result)
            .collect::<Vec<_>>(),
        [504.0, 204.0]
    );
    assert_eq!(
        report
            .decision_items
            .iter()
            .map(|item| item.id.as_str())
            .collect::<Vec<_>>(),
        ["C10", "D1"]
    );
    assert_eq!(
        report
            .review_items
            .iter()
            .map(|item| item.id.as_str())
            .collect::<Vec<_>>(),
        ["C9"]
    );
}

#[test]
fn pptx_text_is_checked_without_changing_the_storyline_lead() {
    let source = r#"
meta:
  title: 移行方針
  doc_type: explanation
  internal: false
  audience: 利用者
  purpose: 移行方針を確認する
  approved: true
claims:
  - id: C1
    section: purpose
    placement: main
    lead: 利用者は金曜までに初期設定を完了する。
    logic: 金曜までに設定を終えると週末から利用できる。
    kind: hypothesis
"#;
    let data = pptx(&[
        (
            "ppt/slides/slide1.xml",
            r#"<p:sld xmlns:p="x" xmlns:a="x"><a:p><a:t>利用者は金曜までに初期設定を完了する。</a:t></a:p><a:p><a:t>推測</a:t></a:p></p:sld>"#,
        ),
        (
            "ppt/slides/slide2.xml",
            r#"<p:sld xmlns:p="x" xmlns:a="x"><a:p><a:t>レビュー対象の確認</a:t></a:p><a:p><a:t>推測した内容のレビュー依頼</a:t></a:p><a:p><a:t>利用者は金曜までに初期設定を完了する。</a:t></a:p></p:sld>"#,
        ),
    ]);
    let design = pptx_storyline_design(&data).unwrap();
    let report = lint_storyline_text(source, Some(&design)).unwrap();
    assert_eq!(report.status, "passed");
    assert_eq!(report.design_check.unwrap().traced, ["C1"]);
}

#[test]
fn design_numbers_with_sentence_punctuation_are_still_traced() {
    let source = r#"
meta:
  title: 数値確認
  doc_type: explanation
  internal: false
  audience: 管理職
  purpose: 数値を確認する
  approved: true
claims:
  - id: C1
    section: purpose
    placement: main
    lead: 利用者は金曜までに初期設定を完了する。
    logic: 金曜までに設定を終えると週末から利用できる。
    kind: fact
    evidence: [利用手順書]
    sources: [利用手順書 p.1]
"#;
    let design = serde_json::json!({
        "slides": [{
            "title": "利用開始手順",
            "body": "利用者は金曜までに初期設定を完了する。追加費用は9,999円。"
        }]
    });

    let report = lint_storyline_text(source, Some(&design)).unwrap();
    assert_eq!(report.status, "passed");
    assert_eq!(report.design_check.unwrap().untraced_numbers, ["9,999"]);
}
