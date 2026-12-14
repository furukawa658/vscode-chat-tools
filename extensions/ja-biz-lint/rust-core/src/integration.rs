use schemars::JsonSchema;
use serde::{Deserialize, Serialize};
use std::collections::HashSet;

#[derive(Debug, Clone, Copy, Deserialize, Serialize, JsonSchema, PartialEq, Eq, Hash)]
#[serde(rename_all = "kebab-case")]
pub enum SlideProducer {
    JaBizLint,
    SlidexRay,
    Human,
}

#[derive(Debug, Clone, Copy, Deserialize, Serialize, JsonSchema, PartialEq, Eq, Hash)]
#[serde(rename_all = "snake_case")]
pub enum SlideLayer {
    Content,
    Layout,
    Visual,
    HumanPending,
}

#[derive(Debug, Clone, Deserialize, Serialize, JsonSchema)]
pub struct SlideArtifactInput {
    pub path: String,
    pub sha256: String,
}

#[derive(Debug, Clone, Deserialize, Serialize, JsonSchema)]
pub struct SlideFindingInput {
    pub code: String,
    pub severity: String,
    pub message: String,
}

#[derive(Debug, Clone, Deserialize, Serialize, JsonSchema)]
pub struct SlideGateInput {
    pub layer: SlideLayer,
    pub status: String,
    #[serde(default)]
    pub findings: Vec<SlideFindingInput>,
}

#[derive(Debug, Clone, Deserialize, Serialize, JsonSchema)]
pub struct SlideReportInput {
    pub producer: SlideProducer,
    pub report_path: String,
    pub artifact_sha256: String,
    pub gates: Vec<SlideGateInput>,
}

#[derive(Debug, Clone, Deserialize, Serialize, JsonSchema)]
pub struct SlideRunInput {
    pub schema_version: String,
    pub run_id: String,
    pub artifact: SlideArtifactInput,
    pub reports: Vec<SlideReportInput>,
    #[serde(default)]
    pub human_pending: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct SlideGateReport {
    pub layer: SlideLayer,
    pub producer: SlideProducer,
    pub report_path: String,
    pub status: String,
    pub message: String,
    pub findings: Vec<SlideFindingInput>,
}

#[derive(Debug, Clone, Serialize)]
pub struct SlideRunReport {
    pub schema_version: String,
    pub run_id: String,
    pub artifact: SlideArtifactInput,
    pub status: String,
    pub gates: Vec<SlideGateReport>,
    pub limitations: Vec<String>,
}

fn valid_sha256(value: &str) -> bool {
    value.len() == 64 && value.chars().all(|character| character.is_ascii_hexdigit())
}

fn normalize_status(raw: &str, findings: &[SlideFindingInput]) -> String {
    let normalized = raw.trim().to_ascii_lowercase().replace('-', "_");
    match normalized.as_str() {
        "rollback_failure" => "rollback_failure".to_string(),
        "unsupported" | "not_supported" => "unsupported".to_string(),
        "stale" | "stale_hash" => "stale".to_string(),
        "failed" | "fail" | "error" => "failed".to_string(),
        "review" | "warning" | "advisory" => {
            if findings
                .iter()
                .any(|finding| finding.severity.eq_ignore_ascii_case("blocking"))
            {
                "failed".to_string()
            } else {
                "review".to_string()
            }
        }
        "passed" | "pass" | "ok" => {
            if findings
                .iter()
                .any(|finding| finding.severity.eq_ignore_ascii_case("blocking"))
            {
                "failed".to_string()
            } else if !findings.is_empty() {
                "review".to_string()
            } else {
                "passed".to_string()
            }
        }
        _ => "unsupported".to_string(),
    }
}

fn geometry_message(producer: SlideProducer, layer: SlideLayer) -> Option<String> {
    match (producer, layer) {
        (SlideProducer::JaBizLint, SlideLayer::Layout | SlideLayer::Visual) => Some(
            "layoutとvisualはSLIDEX-RAYのreportだけを参照する。JA Biz Lintで再実装しない。"
                .to_string(),
        ),
        (SlideProducer::SlidexRay, SlideLayer::Content) => Some(
            "contentはJA Biz Lintのreportだけを参照する。SLIDEX-RAYで再実装しない。".to_string(),
        ),
        (SlideProducer::Human, _) => {
            Some("human gateはreport producerとして指定しない。".to_string())
        }
        _ => None,
    }
}

fn required_gate(
    layer: SlideLayer,
    producer: SlideProducer,
    gates: &[SlideGateReport],
) -> SlideGateReport {
    if let Some(gate) = gates
        .iter()
        .find(|gate| gate.layer == layer && gate.producer == producer)
    {
        return gate.clone();
    }
    SlideGateReport {
        layer,
        producer,
        report_path: String::new(),
        status: "unsupported".to_string(),
        message: format!("{producer:?}の{layer:?} gateが指定されていない。"),
        findings: Vec::new(),
    }
}

pub fn validate_slide_run(input: SlideRunInput) -> Result<SlideRunReport, String> {
    if input.schema_version != "1.0" {
        return Err(format!(
            "schema_versionは1.0が必要: {}",
            input.schema_version
        ));
    }
    if input.run_id.trim().is_empty() {
        return Err("run_idを指定する".to_string());
    }
    if input.artifact.path.trim().is_empty() || !valid_sha256(&input.artifact.sha256) {
        return Err("artifact pathと64桁のSHA-256を指定する".to_string());
    }

    let mut producers = HashSet::new();
    let mut gates = Vec::new();
    for report in input.reports {
        if report.producer == SlideProducer::Human {
            return Err("human_pendingはreportではなく専用配列で指定する".to_string());
        }
        if !producers.insert(report.producer) {
            return Err(format!(
                "同じproducerのreportが重複している: {:?}",
                report.producer
            ));
        }
        if report.report_path.trim().is_empty() {
            return Err("report_pathを指定する".to_string());
        }
        if report.gates.is_empty() {
            gates.push(SlideGateReport {
                layer: match report.producer {
                    SlideProducer::JaBizLint => SlideLayer::Content,
                    SlideProducer::SlidexRay => SlideLayer::Layout,
                    SlideProducer::Human => SlideLayer::HumanPending,
                },
                producer: report.producer,
                report_path: report.report_path.clone(),
                status: "unsupported".to_string(),
                message: "quality gateが1件も報告されていない。".to_string(),
                findings: Vec::new(),
            });
            continue;
        }
        let mut report_layers = HashSet::new();
        for gate in report.gates {
            if !report_layers.insert(gate.layer) {
                return Err(format!("同じlayerのgateが重複している: {:?}", gate.layer));
            }
            let mut status = normalize_status(&gate.status, &gate.findings);
            let mut messages = Vec::new();
            if let Some(owner_message) = geometry_message(report.producer, gate.layer) {
                if !matches!(status.as_str(), "failed" | "rollback_failure") {
                    status = "unsupported".to_string();
                }
                messages.push(owner_message);
            }
            if report.artifact_sha256 != input.artifact.sha256 {
                if !messages.iter().any(|message: &String| {
                    message.contains("SLIDEX-RAY") || message.contains("JA Biz Lint")
                }) {
                    status = "stale".to_string();
                }
                messages.push("reportのartifact SHA-256が今回の成果物と一致しない。".to_string());
            } else if !valid_sha256(&report.artifact_sha256) {
                if messages.is_empty() {
                    status = "stale".to_string();
                }
                messages.push("reportのartifact SHA-256が64桁でない。".to_string());
            }
            let mut message = messages.join(" ");
            if message.is_empty() {
                message = match status.as_str() {
                    "passed" => "gate合格".to_string(),
                    "review" => "確認または修正候補がある。".to_string(),
                    "failed" => "blocking findingがある。".to_string(),
                    "stale" => "reportが今回の成果物に対応しない。".to_string(),
                    "rollback_failure" => "修復のrollbackに失敗した。".to_string(),
                    _ => "対応する検査器がunsupportedを返した。".to_string(),
                };
            }
            gates.push(SlideGateReport {
                layer: gate.layer,
                producer: report.producer,
                report_path: report.report_path.clone(),
                status,
                message,
                findings: gate.findings,
            });
        }
    }

    let content = required_gate(SlideLayer::Content, SlideProducer::JaBizLint, &gates);
    let layout = required_gate(SlideLayer::Layout, SlideProducer::SlidexRay, &gates);
    let visual = required_gate(SlideLayer::Visual, SlideProducer::SlidexRay, &gates);
    for required in [content, layout, visual] {
        if !gates
            .iter()
            .any(|gate| gate.layer == required.layer && gate.producer == required.producer)
        {
            gates.push(required);
        }
    }
    gates.push(SlideGateReport {
        layer: SlideLayer::HumanPending,
        producer: SlideProducer::Human,
        report_path: String::new(),
        status: if input.human_pending.is_empty() {
            "passed"
        } else {
            "review"
        }
        .to_string(),
        message: if input.human_pending.is_empty() {
            "人間の保留判断はない。".to_string()
        } else {
            "人間の判断待ちが残っている。".to_string()
        },
        findings: input
            .human_pending
            .into_iter()
            .map(|message| SlideFindingInput {
                code: "HUMAN-PENDING".to_string(),
                severity: "advisory".to_string(),
                message,
            })
            .collect(),
    });

    let status = if gates
        .iter()
        .any(|gate| matches!(gate.status.as_str(), "failed" | "rollback_failure"))
    {
        "failed"
    } else if gates
        .iter()
        .any(|gate| matches!(gate.status.as_str(), "stale" | "unsupported"))
    {
        "incomplete"
    } else if gates.iter().any(|gate| gate.status == "review") {
        "review"
    } else {
        "passed"
    };

    Ok(SlideRunReport {
        schema_version: input.schema_version,
        run_id: input.run_id,
        artifact: input.artifact,
        status: status.to_string(),
        gates,
        limitations: vec![
            "overflow、overlap、safe marginはSLIDEX-RAYのreportだけを参照する。".to_string(),
            "layoutとvisualの修復はSLIDEX-RAYのallowlistだけに制限し、構造意図が不明なら再生成へ戻す。".to_string(),
            "stale hash、unsupported、rollback failure、人間の保留判断は成功にしない。".to_string(),
        ],
    })
}
