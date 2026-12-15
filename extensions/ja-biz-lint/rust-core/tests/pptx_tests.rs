use ja_biz_lint_core::{analyze_pptx_bytes, Allowance, LintOptions, LintStatus};
use sha2::{Digest, Sha256};
use std::io::Write;

fn pptx(entries: &[(&str, &str)]) -> Vec<u8> {
    let mut cursor = std::io::Cursor::new(Vec::new());
    {
        let mut writer = zip::ZipWriter::new(&mut cursor);
        for (name, content) in entries {
            writer.start_file(*name, zip::write::SimpleFileOptions::default()).unwrap();
            writer.write_all(content.as_bytes()).unwrap();
        }
        writer.finish().unwrap();
    }
    cursor.into_inner()
}

#[test]
fn pptx_slide_and_notes_use_japanese_lint_with_locations() {
    let data = pptx(&[
        (
            "ppt/slides/slide1.xml",
            r#"<p:sld xmlns:p="x" xmlns:a="x"><p:cSld><p:spTree><a:p><a:r><a:t>API契約 &amp;</a:t></a:r><a:br/><a:r><a:t>シームレスにつなぎます。</a:t></a:r></a:p></p:spTree></p:cSld></p:sld>"#,
        ),
        (
            "ppt/notesSlides/notesSlide1.xml",
            r#"<p:notes xmlns:p="x" xmlns:a="x"><p:cSld><p:spTree><a:p><a:r><a:t>北極星を示します。</a:t></a:r></a:p></p:spTree></p:cSld></p:notes>"#,
        ),
    ]);
    let options = LintOptions {
        vocabulary_preset: Some("slide-business-ja".to_string()),
        ..LintOptions::default()
    };

    let report = analyze_pptx_bytes(&data, &options).unwrap();
    assert_eq!(report.status, LintStatus::Reject);
    let findings = report.blocking.iter().chain(report.advisory.iter()).collect::<Vec<_>>();
    assert!(findings.iter().any(|item| item.location.as_ref().is_some_and(|location|
        location.slide == 1 && location.container == "slide" && location.paragraph == 1
    )));
    assert!(findings.iter().any(|item| item.location.as_ref().is_some_and(|location|
        location.slide == 1 && location.container == "notes" && location.paragraph == 1
    )));
    assert!(
        findings.iter().any(|item| item.excerpt.contains("API契約 & シームレス")),
        "excerpts: {:?}",
        findings.iter().map(|item| &item.excerpt).collect::<Vec<_>>()
    );
    assert!(findings.iter().all(|item| item.fix.is_none()));
    assert!(report.limitations.iter().any(|item| item.contains("画像内文字")));
}

#[test]
fn pptx_structured_allowance_uses_part_paragraph_and_archive_hash() {
    let original = "API契約をシームレスにつなぎます。";
    let xml = format!(r#"<p:sld xmlns:p="x" xmlns:a="x"><a:p><a:t>{original}</a:t></a:p></p:sld>"#);
    let data = pptx(&[("ppt/slides/slide1.xml", &xml)]);
    let hash = format!("{:x}", Sha256::digest(&data));
    let mut options = LintOptions {
        vocabulary_preset: Some("slide-business-ja".to_string()),
        ..LintOptions::default()
    };
    options.allow.push(Allowance {
        term: "シームレス".to_string(),
        reason: "原稿の固有仕様名".to_string(),
        path: Some("ppt/slides/slide1.xml#paragraph=1".to_string()),
        original: Some(original.to_string()),
        source_sha256: Some(hash),
    });
    let report = analyze_pptx_bytes(&data, &options).unwrap();
    assert!(!report.blocking.iter().any(|item| item.rule_id == "banned_term"));
    assert_eq!(report.allowed_terms.len(), 1);
}

#[test]
fn oversized_pptx_part_is_rejected_before_extraction() {
    let oversized = "x".repeat((5 * 1024 * 1024) + 1);
    let data = pptx(&[("ppt/slides/slide1.xml", &oversized)]);
    let error = analyze_pptx_bytes(&data, &LintOptions::default()).unwrap_err();
    assert!(error.contains("5MB"));
}

#[test]
fn corrupt_pptx_is_rejected_without_panicking() {
    let error = analyze_pptx_bytes(b"not-a-pptx", &LintOptions::default()).unwrap_err();
    assert!(error.contains("PPTX"));
}
