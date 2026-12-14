use ja_biz_lint_core::{CorpusDocument, CorpusTerm, lint_corpus_documents};

fn document(id: &str, format: &str, text: &str) -> CorpusDocument {
    CorpusDocument {
        id: id.to_string(),
        format: format.to_string(),
        text: text.to_string(),
    }
}

#[test]
fn explicit_term_variation_is_confirmed_while_value_differences_are_candidates() {
    let documents = vec![
        document(
            "proposal.md",
            "markdown",
            "申込者は3営業日以内に申請する。\n期限: 2027-03-31\n状態: 承認待ち\n",
        ),
        document(
            "storyline.yaml",
            "yaml",
            "申請者は4営業日以内に申請する。\n期限: 2027年4月1日\n状態: 却下\n",
        ),
    ];
    let terms = vec![CorpusTerm {
        preferred: "申込者".to_string(),
        variants: vec!["申請者".to_string()],
    }];

    let report = lint_corpus_documents(&documents, &terms);

    assert_eq!(report.status, "review");
    assert!(report.findings.iter().any(|finding| {
        finding.classification == "confirmed"
            && finding.category == "term"
            && finding.relation == "cross-file"
            && finding.key == "申込者"
    }));
    for (category, key) in [("date", "期限"), ("number", "営業日"), ("state", "状態")] {
        assert!(report.findings.iter().any(|finding| {
            finding.classification == "candidate"
                && finding.category == category
                && finding.relation == "cross-file"
                && finding.key == key
        }));
    }
}

#[test]
fn same_document_conflicts_and_cross_file_missing_references_are_separate() {
    let documents = vec![
        document(
            "plan.md",
            "markdown",
            "期限: 2027-03-31\n期限: 2027-04-01\nページ参照: p.12\nマイルストーン: M2\n営業日: 3営業日\n",
        ),
        document("deck.pptx", "pptx", "工程を説明する。\n"),
    ];

    let report = lint_corpus_documents(&documents, &[]);

    assert!(report.findings.iter().any(|finding| {
        finding.classification == "candidate"
            && finding.category == "date"
            && finding.relation == "within-document"
            && finding.key == "期限"
    }));
    for key in ["期限", "ページ参照", "マイルストーン", "営業日"] {
        assert!(report.findings.iter().any(|finding| {
            finding.classification == "candidate"
                && finding.category == "missing"
                && finding.relation == "cross-file"
                && finding.key == key
        }));
    }
}

#[test]
fn consistent_corpus_passes_without_findings() {
    let documents = vec![
        document(
            "plan.md",
            "markdown",
            "期限: 2027-03-31\n状態: 承認待ち\n営業日: 3営業日\n費用: 300万円\nマイルストーン: M123\n",
        ),
        document(
            "storyline.yaml",
            "yaml",
            "期限は31/3/2027、状態は承認待ち、3営業日を要する。\n費用: 3,000,000円\nマイルストーン: M１２３\nマイルストーン: 123日\nマイルストーン: 未定、説明は5行\n",
        ),
    ];

    let report = lint_corpus_documents(&documents, &[]);

    assert_eq!(report.status, "passed", "findings: {:?}", report.findings);
    assert!(report.findings.is_empty());
}
