use ja_biz_lint_core::{
    SlideArtifactInput, SlideFindingInput, SlideGateInput, SlideLayer, SlideProducer,
    SlideReportInput, SlideRunInput, validate_slide_run,
};

fn hash(character: char) -> String {
    std::iter::repeat_n(character, 64).collect()
}

fn gate(layer: SlideLayer, status: &str) -> SlideGateInput {
    SlideGateInput {
        layer,
        status: status.to_string(),
        findings: Vec::new(),
    }
}

fn run() -> SlideRunInput {
    SlideRunInput {
        schema_version: "1.0".to_string(),
        run_id: "run-001".to_string(),
        artifact: SlideArtifactInput {
            path: "deck.pptx".to_string(),
            sha256: hash('a'),
        },
        reports: vec![
            SlideReportInput {
                producer: SlideProducer::JaBizLint,
                report_path: "reports/ja-biz-lint.json".to_string(),
                artifact_sha256: hash('a'),
                gates: vec![gate(SlideLayer::Content, "passed")],
            },
            SlideReportInput {
                producer: SlideProducer::SlidexRay,
                report_path: "reports/slidex-ray.json".to_string(),
                artifact_sha256: hash('a'),
                gates: vec![
                    gate(SlideLayer::Layout, "passed"),
                    gate(SlideLayer::Visual, "passed"),
                ],
            },
        ],
        human_pending: Vec::new(),
    }
}

#[test]
fn common_schema_separates_content_layout_visual_and_human_pending() {
    let mut input = run();
    input.reports[1].gates[0].status = "review".to_string();
    input.reports[1].gates[0].findings.push(SlideFindingInput {
        code: "SLX-OVERLAP".to_string(),
        severity: "advisory".to_string(),
        message: "重なり候補を確認する。".to_string(),
    });
    input
        .human_pending
        .push("承認者が最終配色を確認する。".to_string());

    let report = validate_slide_run(input).unwrap();

    assert_eq!(report.status, "review");
    assert_eq!(report.gates.len(), 4);
    assert!(
        report
            .gates
            .iter()
            .any(|gate| gate.layer == SlideLayer::Content
                && gate.producer == SlideProducer::JaBizLint)
    );
    assert!(
        report
            .gates
            .iter()
            .any(|gate| gate.layer == SlideLayer::Layout
                && gate.producer == SlideProducer::SlidexRay)
    );
    assert!(
        report
            .gates
            .iter()
            .any(|gate| gate.layer == SlideLayer::Visual
                && gate.producer == SlideProducer::SlidexRay)
    );
    assert!(
        report
            .gates
            .iter()
            .any(|gate| gate.layer == SlideLayer::HumanPending && gate.status == "review")
    );
    assert_eq!(
        report
            .gates
            .iter()
            .find(|gate| gate.layer == SlideLayer::Layout)
            .unwrap()
            .findings[0]
            .code,
        "SLX-OVERLAP"
    );
}

#[test]
fn stale_hash_and_unsupported_never_become_success() {
    let mut stale = run();
    stale.reports[0].artifact_sha256 = hash('b');
    let report = validate_slide_run(stale).unwrap();
    assert_eq!(report.status, "incomplete");
    assert_eq!(report.gates[0].status, "stale");

    let mut unsupported = run();
    unsupported.reports[1].gates[0].status = "unsupported".to_string();
    let report = validate_slide_run(unsupported).unwrap();
    assert_eq!(report.status, "incomplete");
    assert!(
        report
            .gates
            .iter()
            .any(|gate| gate.layer == SlideLayer::Layout && gate.status == "unsupported")
    );
}

#[test]
fn rollback_failure_never_becomes_success() {
    let mut input = run();
    input.reports[1].gates[0].status = "rollback_failure".to_string();

    let report = validate_slide_run(input).unwrap();

    assert_eq!(report.status, "failed");
    assert!(
        report
            .gates
            .iter()
            .any(|gate| gate.layer == SlideLayer::Layout && gate.status == "rollback_failure")
    );
}

#[test]
fn rollback_failure_keeps_failed_severity_even_with_owner_violation() {
    let mut input = run();
    input.reports[0].gates.push(SlideGateInput {
        layer: SlideLayer::Layout,
        status: "rollback_failure".to_string(),
        findings: Vec::new(),
    });

    let report = validate_slide_run(input).unwrap();

    assert_eq!(report.status, "failed");
    let invalid = report
        .gates
        .iter()
        .find(|gate| gate.layer == SlideLayer::Layout && gate.producer == SlideProducer::JaBizLint)
        .unwrap();
    assert_eq!(invalid.status, "rollback_failure");
    assert!(invalid.message.contains("SLIDEX-RAY"));
}

#[test]
fn ja_biz_lint_cannot_claim_slidex_geometry_findings() {
    let mut input = run();
    input.reports[0].artifact_sha256 = hash('b');
    input.reports[0].gates.push(SlideGateInput {
        layer: SlideLayer::Layout,
        status: "passed".to_string(),
        findings: vec![SlideFindingInput {
            code: "OVERFLOW".to_string(),
            severity: "advisory".to_string(),
            message: "JA Biz Lintから図形overflowを報告した。".to_string(),
        }],
    });

    let report = validate_slide_run(input).unwrap();

    assert_eq!(report.status, "incomplete");
    let invalid = report
        .gates
        .iter()
        .find(|gate| gate.layer == SlideLayer::Layout && gate.producer == SlideProducer::JaBizLint)
        .unwrap();
    assert_eq!(invalid.status, "unsupported");
    assert!(invalid.message.contains("SLIDEX-RAY"));
    assert!(invalid.message.contains("SHA-256"));
}

#[test]
fn missing_required_gate_is_incomplete() {
    let mut input = run();
    input.reports[1]
        .gates
        .retain(|gate| gate.layer != SlideLayer::Visual);

    let report = validate_slide_run(input).unwrap();

    assert_eq!(report.status, "incomplete");
    assert!(report.gates.iter().any(|gate| {
        gate.layer == SlideLayer::Visual
            && gate.producer == SlideProducer::SlidexRay
            && gate.status == "unsupported"
    }));
}
