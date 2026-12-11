use ja_biz_lint_core::{analyze_pptx_bytes, LintOptions, LintStatus};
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
