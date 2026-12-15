use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::{
    fs,
    io::{BufRead, BufReader, Write},
    process::{Command, Stdio},
    time::{SystemTime, UNIX_EPOCH},
};

fn write_pptx_with_text(path: &std::path::Path, text: &str) {
    let file = fs::File::create(path).unwrap();
    let mut archive = zip::ZipWriter::new(file);
    archive.start_file("ppt/slides/slide1.xml", zip::write::SimpleFileOptions::default()).unwrap();
    let xml = format!(r#"<p:sld xmlns:p="x" xmlns:a="x"><p:cSld><p:spTree><a:p><a:r><a:t>{text}</a:t></a:r></a:p></p:spTree></p:cSld></p:sld>"#);
    archive.write_all(xml.as_bytes()).unwrap();
    archive.finish().unwrap();
}

fn write_pptx(path: &std::path::Path) {
    write_pptx_with_text(path, "API契約をシームレスにつなぎます。");
}

fn temp_dir() -> std::path::PathBuf {
    let nonce = SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_nanos();
    let path = std::env::temp_dir().join(format!("ja-biz-lint-mcp-{}-{nonce}", std::process::id()));
    fs::create_dir_all(&path).unwrap();
    path
}

fn call(stdin: &mut impl Write, id: i32, method: &str, params: Option<Value>) {
    let mut message = json!({"jsonrpc":"2.0","id":id,"method":method});
    if let Some(params) = params { message["params"] = params; }
    writeln!(stdin, "{}", message).unwrap();
}

#[test]
fn mcp_write_gate_verify_and_path_safety_work_over_stdio() {
    let directory = fs::canonicalize(temp_dir()).unwrap();
    let log = directory.join("log.jsonl");
    let target = directory.join("doc.md");
    let presentation = directory.join("deck.pptx");
    let allowance_document = directory.join("allowance.md");
    let storyline = directory.join("storyline.yaml");
    let corpus_markdown = directory.join("corpus.md");
    let corpus_yaml = directory.join("corpus.yaml");
    let corpus_pptx = directory.join("corpus.pptx");
    let baseline_path = directory.join("baseline.json");
    let outside = directory.parent().unwrap().join(format!("ja-biz-lint-outside-{}.md", std::process::id()));
    write_pptx(&presentation);
    write_pptx_with_text(&corpus_pptx, "申込者の期限は2027年3月31日、状態は承認待ち、3営業日を要する。");
    fs::write(&baseline_path, serde_json::to_string(&json!({
        "blocking": [
            {"rule_id":"translationese","severity":"warning","line":1,"column":1,"excerpt":"設定を変更することができます。"},
            {"rule_id":"hedge","severity":"warning","line":2,"column":1,"excerpt":"一概には言えません。"}
        ],
        "advisory": []
    })).unwrap()).unwrap();
    fs::write(&allowance_document, "関係部門とアラインしたうえで進めます。\n").unwrap();
    fs::write(&corpus_markdown, "申込者の手順。\n期限: 2027-03-31\n状態: 承認待ち\n営業日: 3営業日\n").unwrap();
    fs::write(&corpus_yaml, "申請者の手順。\n期限: 2027年4月1日\n状態: 承認待ち\n営業日: 3営業日\n").unwrap();
    fs::write(&storyline, r#"meta:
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
    evidence: [設定手順書1節]
    sources: [利用手順書 p.1]
    kind: fact
"#).unwrap();
    let allowance_source = fs::read(&allowance_document).unwrap();
    let allowance_hash = format!("{:x}", Sha256::digest(&allowance_source));
    let allowance_path = fs::canonicalize(&allowance_document).unwrap();

    let mut child = Command::new(env!("CARGO_BIN_EXE_ja-biz-lint"))
        .env("JA_BIZ_LINT_ROOTS", &directory)
        .env("JA_BIZ_LINT_LOG", &log)
        .stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::piped())
        .spawn().unwrap();

    let mut stdin = child.stdin.take().unwrap();
    let stdout = child.stdout.take().unwrap();
    let (tx, rx) = std::sync::mpsc::channel();
    let reader = std::thread::spawn(move || {
        for line in BufReader::new(stdout).lines().map_while(Result::ok) {
            if line.trim().is_empty() { continue; }
            if let Ok(value) = serde_json::from_str::<Value>(&line)
                && let Some(id) = value["id"].as_i64()
            {
                let _ = tx.send((id, value));
            }
        }
    });

    let mut replies = std::collections::HashMap::new();
    call(&mut stdin, 1, "initialize", Some(json!({
        "protocolVersion":"2025-06-18",
        "capabilities":{},
        "clientInfo":{"name":"mcp-integration-test","version":"0.1.0"}
    })));
    writeln!(stdin, "{}", json!({"jsonrpc":"2.0","method":"notifications/initialized"})).unwrap();
    call(&mut stdin, 2, "tools/list", None);
    stdin.flush().unwrap();

    for id in 1..=2 {
        let (received, value) = rx.recv_timeout(std::time::Duration::from_secs(10)).expect("MCP response timeout");
        assert_eq!(received, i64::from(id));
        replies.insert(received, value["result"].clone());
    }

    let scenarios = vec![
        (3, json!({"name":"write_japanese_document","arguments":{"path":target,"content":"設定を変更することができます。"}})),
        (4, json!({"name":"write_japanese_document","arguments":{"path":target,"content":"設定は**(画面)**から変更できる。"}})),
        (5, json!({"name":"write_japanese_document","arguments":{"path":target,"content":"設定は画面から変更できる。"}})),
        (6, json!({"name":"write_japanese_document","arguments":{"path":outside,"content":"設定は画面から変更できる。"}})),
        (7, json!({"name":"write_japanese_document","arguments":{"path":directory.join("doc.ps1"),"content":"設定は画面から変更できる。"}})),
        (8, json!({"name":"verify_rewrite","arguments":{"original":"期間は5日です。","rewritten":"期間は1日です。"}})),
        (9, json!({"name":"verify_rewrite","arguments":{"original":"API２０２６を確認する。","rewritten":"API2026を確認する。"}})),
        (10, json!({"name":"write_japanese_document","arguments":{"path":target,"overwrite":true,"content":"設定は(**画面**)から変更してください。"}})),
        (11, json!({"name":"verify_rewrite","arguments":{"original":"請求対象は5件で、承認対象は1件です。","rewritten":"請求対象は1件で、承認対象は5件です。","protected_values":[{"label":"請求対象","value":"請求対象は5件"}]}})),
        (12, json!({"name":"lint_japanese","arguments":{"file_path":presentation,"vocabulary_preset":"slide-business-ja"}})),
        (13, json!({"name":"verify_rewrite","arguments":{"original":"担当者は田中です。期限は2027年3月末です。","rewritten":"担当者は田中です。期限は2027年3月末です。","protected_values":[{"label":"担当","value":"担当者は田中"},{"label":"期限","value":"2027年3月末"}]}})),
        (14, json!({"name":"lint_japanese","arguments":{"file_path":allowance_document.clone(),"vocabulary_path":std::env::var("JA_BIZ_LINT_VOCABULARY").ok(),"allow":[{"term":"アライン","reason":"原稿の固有仕様名","path":allowance_path.clone(),"original":"関係部門とアラインしたうえで進めます。","source_sha256":allowance_hash.clone()}]}})),
        (15, json!({"name":"write_japanese_document","arguments":{"path":allowance_document.clone(),"overwrite":true,"content":"関係部門とアラインしたうえで進めます。","allow":[{"term":"アライン","reason":"原稿の固有仕様名","path":allowance_path,"original":"関係部門とアラインしたうえで進めます。","source_sha256":allowance_hash}]}})),
        (16, json!({"name":"lint_storyline","arguments":{"file_path":storyline}})),
        (17, json!({"name":"lint_corpus","arguments":{"paths":[corpus_markdown, corpus_yaml, corpus_pptx],"terms":[{"preferred":"申込者","variants":["申請者"]}]}})),
        (18, json!({"name":"validate_slide_run","arguments":{"schema_version":"1.0","run_id":"run-mcp","artifact":{"path":"deck.pptx","sha256":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"},"reports":[{"producer":"ja-biz-lint","report_path":"reports/ja.json","artifact_sha256":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","gates":[{"layer":"content","status":"passed"}]},{"producer":"slidex-ray","report_path":"reports/slidex.json","artifact_sha256":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","gates":[{"layer":"layout","status":"passed"},{"layer":"visual","status":"passed"}]}],"human_pending":[]}})),
        (19, json!({"name":"lint_japanese","arguments":{"text":"設定は画面から変更できます。\n一概には言えません。\nここで大事なのは、担当者を決めることです。","baseline_path":baseline_path}})),
    ];
    for (id, params) in scenarios {
        call(&mut stdin, id, "tools/call", Some(params));
        stdin.flush().unwrap();
        let (received, value) = rx.recv_timeout(std::time::Duration::from_secs(10)).expect("MCP response timeout");
        assert_eq!(received, i64::from(id));
        replies.insert(received, value["result"].clone());
    }
    drop(stdin);
    let status = child.wait().unwrap();
    let stderr = child.stderr.take().map(|stream| {
        use std::io::Read;
        let mut value = String::new();
        let mut stream = stream;
        stream.read_to_string(&mut value).unwrap();
        value
    }).unwrap_or_default();
    assert!(status.success(), "{stderr}");
    reader.join().unwrap();
    assert!(replies.contains_key(&2), "reply ids: {:?}; replies: {:?}", replies.keys().collect::<Vec<_>>(), replies);

    assert!(replies[&2].get("tools").is_some(), "tools reply: {:?}", replies[&2]);
    let names = replies[&2]["tools"].as_array().unwrap().iter().map(|tool| tool["name"].as_str().unwrap()).collect::<Vec<_>>();
    assert!(names.contains(&"lint_japanese"));
    assert!(names.contains(&"write_japanese_document"));
    assert!(names.contains(&"verify_rewrite"));
    assert!(names.contains(&"lint_storyline"));
    assert!(names.contains(&"lint_corpus"));
    assert!(names.contains(&"validate_slide_run"));

    assert_eq!(replies[&3]["isError"].as_bool(), Some(true), "reply 3: {:?}", replies[&3]);
    assert_eq!(replies[&4]["isError"].as_bool(), Some(false));
    assert_eq!(replies[&5]["isError"].as_bool(), Some(true), "reply 5: {:?}", replies[&5]);
    assert_eq!(replies[&6]["isError"].as_bool(), Some(true), "reply 6: {:?}", replies[&6]);
    assert_eq!(replies[&7]["isError"].as_bool(), Some(true), "reply 7: {:?}", replies[&7]);
    assert_eq!(replies[&8]["isError"].as_bool(), Some(true), "rewrite reply 8: {:?}", replies[&8]);
    assert_eq!(replies[&9]["isError"].as_bool(), Some(false));
    assert_eq!(replies[&10]["isError"].as_bool(), Some(false));
    assert_eq!(replies[&11]["isError"].as_bool(), Some(true), "rewrite reply 11: {:?}", replies[&11]);
    let protected_report = replies[&11]["content"][0]["text"].as_str().unwrap();
    assert!(protected_report.contains("protected_changes"), "{protected_report}");
    assert!(protected_report.contains("請求対象"), "{protected_report}");
    assert_eq!(replies[&12]["isError"].as_bool(), Some(false), "pptx reply 12: {:?}", replies[&12]);
    assert_eq!(replies[&13]["isError"].as_bool(), Some(false), "protected rewrite reply 13: {:?}", replies[&13]);
    let structured_report: Value = serde_json::from_str(replies[&14]["content"][0]["text"].as_str().unwrap()).unwrap();
    assert_eq!(structured_report["status"], "pass");
    assert_eq!(structured_report["allowed_terms"].as_array().unwrap().len(), 1);
    assert_eq!(replies[&15]["isError"].as_bool(), Some(false), "structured write reply 15: {:?}", replies[&15]);
    assert_eq!(replies[&16]["isError"].as_bool(), Some(false), "storyline reply 16: {:?}", replies[&16]);
    let storyline_report: Value = serde_json::from_str(replies[&16]["content"][0]["text"].as_str().unwrap()).unwrap();
    assert_eq!(storyline_report["status"], "passed");
    assert_eq!(storyline_report["story"].as_array().unwrap().len(), 1);
    assert_eq!(replies[&17]["isError"].as_bool(), Some(false), "corpus reply 17: {:?}", replies[&17]);
    let corpus_report: Value = serde_json::from_str(replies[&17]["content"][0]["text"].as_str().unwrap()).unwrap();
    assert_eq!(corpus_report["status"], "review");
    assert_eq!(corpus_report["document_count"], 3);
    assert_eq!(corpus_report["formats"].as_array().unwrap().len(), 3);
    assert!(corpus_report["findings"].as_array().unwrap().iter().any(|finding| finding["classification"] == "confirmed" && finding["category"] == "term"));
    assert!(corpus_report["findings"].as_array().unwrap().iter().any(|finding| finding["classification"] == "candidate" && finding["category"] == "date"));
    assert_eq!(replies[&18]["isError"].as_bool(), Some(false), "slide-run reply 18: {:?}", replies[&18]);
    let slide_run_report: Value = serde_json::from_str(replies[&18]["content"][0]["text"].as_str().unwrap()).unwrap();
    assert_eq!(slide_run_report["status"], "passed");
    assert_eq!(slide_run_report["gates"].as_array().unwrap().len(), 4);
    assert_eq!(replies[&19]["isError"].as_bool(), Some(false), "baseline reply 19: {:?}", replies[&19]);
    let baseline_report: Value = serde_json::from_str(replies[&19]["content"][0]["text"].as_str().unwrap()).unwrap();
    assert!(baseline_report["diff"]["resolved"].as_array().unwrap().iter().any(|item| item["rule_id"] == "translationese"));
    assert!(baseline_report["diff"]["persisting"].as_array().unwrap().iter().any(|item| item["rule_id"] == "hedge"));
    assert!(baseline_report["diff"]["new"].as_array().unwrap().iter().any(|item| item["rule_id"] == "filler_phrase"));
    let pptx_report = replies[&12]["content"][0]["text"].as_str().unwrap();
    assert!(pptx_report.contains("\"container\": \"slide\""), "{pptx_report}");
    assert!(pptx_report.contains("画像内文字"), "{pptx_report}");

    assert_eq!(fs::read_to_string(&target).unwrap(), "設定は(**画面**)から変更してください。");
    assert_eq!(fs::read_to_string(&allowance_document).unwrap(), "関係部門とアラインしたうえで進めます。");
    assert_eq!(fs::read_to_string(&log).unwrap().lines().count(), 4);

    let _ = fs::remove_file(outside);
    let _ = fs::remove_dir_all(directory);
}
