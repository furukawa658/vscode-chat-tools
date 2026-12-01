use serde_json::Value;
use std::fs;
use std::io::Write;
use std::path::PathBuf;
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicUsize, Ordering};

static WORKSPACE_SEQUENCE: AtomicUsize = AtomicUsize::new(0);

fn binary() -> PathBuf {
    PathBuf::from(env!("CARGO_BIN_EXE_shintoghi"))
}

fn workspace() -> PathBuf {
    let sequence = WORKSPACE_SEQUENCE.fetch_add(1, Ordering::Relaxed);
    let root = std::env::temp_dir().join(format!("shintoghi-cli-{}-{sequence}", std::process::id()));
    let _ = fs::remove_dir_all(&root);
    fs::create_dir_all(&root).unwrap();
    for name in ["list", "create", "update", "delete"] {
        fs::write(root.join(format!("{name}.ts")), format!(
            "import {{ authorize }} from './auth'; export async function {name}Item(request) {{ const user = authorize(request); if (!user) return error('forbidden'); return {{ ok: true, item: await repository.{name}(request.id) }}; }}"
        )).unwrap();
    }
    root
}

#[test]
fn check_file_blocks_once_then_suppresses_same_content() {
    let root = workspace();
    let target = root.join("update.ts");
    fs::write(&target, "export const handler = input => database.rawSql(input.sql);").unwrap();
    let state = root.join("state.json");
    let output = Command::new(binary()).args([
        "check-file",
        target.to_string_lossy().as_ref(),
        "--state",
        state.to_string_lossy().as_ref(),
    ]).output().unwrap();
    assert_eq!(output.status.code(), Some(2));
    let first: Value = serde_json::from_slice(&output.stdout).unwrap();
    assert_eq!(first["verdict"], "outlier");
    assert_eq!(first["loop_guard"], "blocked-once");

    let output = Command::new(binary()).args([
        "check-file",
        target.to_string_lossy().as_ref(),
        "--state",
        state.to_string_lossy().as_ref(),
    ]).output().unwrap();
    assert!(output.status.success());
    let second: Value = serde_json::from_slice(&output.stdout).unwrap();
    assert_eq!(second["loop_guard"], "suppressed-repeated-content");
}

#[test]
fn concurrent_checks_keep_loop_state_valid() {
    let root = workspace();
    let target = root.join("update.ts");
    fs::write(&target, "export const handler = input => database.rawSql(input.sql);").unwrap();
    let state = root.join("state.json");
    let target_string = target.to_string_lossy().to_string();
    let state_string = state.to_string_lossy().to_string();
    let args = ["check-file", target_string.as_str(), "--state", state_string.as_str()];
    let first = Command::new(binary()).args(args).stdout(Stdio::piped()).spawn().unwrap();
    let second = Command::new(binary()).args(args).stdout(Stdio::piped()).spawn().unwrap();
    let outputs = [first.wait_with_output().unwrap(), second.wait_with_output().unwrap()];
    let guards = outputs.iter().map(|output| {
        let verdict: Value = serde_json::from_slice(&output.stdout).unwrap();
        verdict["loop_guard"].as_str().unwrap().to_string()
    }).collect::<Vec<_>>();
    assert!(guards.contains(&"blocked-once".to_string()));
    assert!(guards.contains(&"suppressed-repeated-content".to_string()));
    let state_json: Value = serde_json::from_str(&fs::read_to_string(&state).unwrap()).unwrap();
    assert_eq!(state_json["files"].as_object().unwrap().len(), 1);
}

#[test]
fn mcp_lists_verification_tools() {
    let mut child = Command::new(binary()).arg("mcp")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .spawn().unwrap();
    let stdin = child.stdin.as_mut().unwrap();
    writeln!(stdin, "{}", r#"{"jsonrpc":"2.0","id":1,"method":"tools/list"}"#).unwrap();
    drop(child.stdin.take());
    let output = child.wait_with_output().unwrap();
    assert!(output.status.success());
    let response: Value = serde_json::from_slice(&output.stdout).unwrap();
    let tools = response["result"]["tools"].as_array().unwrap();
    let names = tools.iter().filter_map(|tool| tool["name"].as_str()).collect::<Vec<_>>();
    assert_eq!(names, vec!["verify_file", "verify_and_rank_candidates"]);

    let candidate_tool = tools.iter().find(|tool| tool["name"] == "verify_and_rank_candidates").unwrap();
    let item_schema = &candidate_tool["inputSchema"]["properties"]["candidates"]["items"];
    assert_eq!(item_schema["type"], "object");
    assert_eq!(item_schema["required"], serde_json::json!(["id", "text"]));
    assert_eq!(item_schema["properties"]["strategy"]["type"], "string");
}

#[test]
fn mcp_ranks_candidates() {
    let root = workspace();
    let mut child = Command::new(binary()).arg("mcp")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .spawn().unwrap();
    let request = serde_json::json!({
        "jsonrpc": "2.0",
        "id": 9,
        "method": "tools/call",
        "params": {
            "name": "verify_and_rank_candidates",
            "arguments": {
                "target_dir": root,
                "candidates": [
                    { "id": "raw", "text": "database.rawSql(input);", "strategy": "raw" },
                    { "id": "idiomatic", "text": fs::read_to_string(root.join("list.ts")).unwrap(), "strategy": "idiomatic" }
                ]
            }
        }
    });
    writeln!(child.stdin.as_mut().unwrap(), "{request}").unwrap();
    drop(child.stdin.take());
    let output = child.wait_with_output().unwrap();
    assert!(output.status.success());
    let response: Value = serde_json::from_slice(&output.stdout).unwrap();
    let structured = &response["result"]["structuredContent"];
    assert_eq!(structured["ranked"].as_array().unwrap().len(), 2);
}

#[test]
fn mcp_rejects_oversized_candidates() {
    let root = workspace();
    let mut child = Command::new(binary()).arg("mcp")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .spawn().unwrap();
    let request = serde_json::json!({
        "jsonrpc": "2.0",
        "id": 10,
        "method": "tools/call",
        "params": {
            "name": "verify_and_rank_candidates",
            "arguments": {
                "target_dir": root,
                "candidates": [{ "id": "huge", "text": "x".repeat(200_001), "strategy": "raw" }]
            }
        }
    });
    writeln!(child.stdin.as_mut().unwrap(), "{request}").unwrap();
    drop(child.stdin.take());
    let output = child.wait_with_output().unwrap();
    assert!(output.status.success());
    let response: Value = serde_json::from_slice(&output.stdout).unwrap();
    assert!(response["error"]["message"].as_str().unwrap().contains("exceeds 200000 bytes"));
}
