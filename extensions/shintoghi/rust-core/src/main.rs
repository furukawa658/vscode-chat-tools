use clap::{Parser, Subcommand};
use fs2::FileExt;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use shintoghi_core::{analyze_structural_documents, AnalysisOptions, StructuralDocument, StructuralVerdict, Verdict};
use std::cmp::Ordering;
use std::collections::HashMap;
use std::ffi::OsStr;
use std::fs::{self, File};
use std::io::{self, BufRead, Write};
use std::path::{Path, PathBuf};

const DEFAULT_EXTENSIONS: &[&str] = &["ts", "tsx", "cs", "rs", "py", "go"];
const LOOP_STATE_TTL_SECONDS: u64 = 30 * 60;
const MAX_CANDIDATES: usize = 50;
const MAX_CANDIDATE_BYTES: usize = 200_000;

#[derive(Debug, Parser)]
#[command(name = "shintoghi", version, about = "Pure-Rust structural outlier guard")]
struct Cli {
    #[command(subcommand)]
    command: Commands,
}

#[derive(Debug, Subcommand)]
enum Commands {
    CheckFile(CommonFileArgs),
    Verify(CommonFileArgs),
    Scan {
        directory: PathBuf,
        #[arg(long, default_value_t = 40)]
        max_reference_files: usize,
        #[arg(long, default_value_t = 200_000)]
        max_file_bytes: u64,
        #[arg(long, default_value_t = 200)]
        max_files: usize,
        #[arg(long, default_value_t = 3)]
        min_reference_files: usize,
        #[arg(long, default_value_t = 3)]
        rank: usize,
        #[arg(long, default_value_t = 0.05)]
        alpha: f64,
    },
    Mcp,
}

#[derive(Debug, clap::Args, Clone)]
struct CommonFileArgs {
    file: PathBuf,
    #[arg(long, default_value_t = 40)]
    max_reference_files: usize,
    #[arg(long, default_value_t = 200_000)]
    max_file_bytes: u64,
    #[arg(long, default_value_t = 3)]
    min_reference_files: usize,
    #[arg(long, default_value_t = 3)]
    rank: usize,
    #[arg(long, default_value_t = 0.05)]
    alpha: f64,
    #[arg(long)]
    state: Option<PathBuf>,
}

#[derive(Default, Deserialize, Serialize)]
struct LoopState {
    files: HashMap<String, LoopRecord>,
}

#[derive(Clone, Deserialize, Serialize)]
struct LoopRecord {
    content_hash: String,
    attempts: u32,
    #[serde(default)]
    updated_at: u64,
}

#[derive(Serialize)]
struct CliVerdict {
    #[serde(flatten)]
    verdict: StructuralVerdict,
    loop_guard: String,
}

#[derive(Clone, Deserialize, Serialize)]
struct CandidateInput {
    id: String,
    text: String,
    #[serde(default)]
    strategy: String,
}

#[derive(Default, Deserialize, Serialize)]
struct BanditState {
    strategies: HashMap<String, BanditStats>,
}

#[derive(Clone, Default, Deserialize, Serialize)]
struct BanditStats {
    count: u64,
    reward_total: f64,
}

#[derive(Serialize)]
struct RankedCandidate {
    id: String,
    strategy: String,
    verdict: StructuralVerdict,
    reward: f64,
    ucb_score: f64,
}

fn is_target(path: &Path) -> bool {
    path.extension()
        .and_then(OsStr::to_str)
        .map(|extension| DEFAULT_EXTENSIONS.contains(&extension.to_ascii_lowercase().as_str()))
        .unwrap_or(false)
}

fn documents_for(directory: &Path, max_files: usize, max_file_bytes: u64) -> io::Result<Vec<StructuralDocument>> {
    let mut paths = fs::read_dir(directory)?
        .filter_map(Result::ok)
        .filter_map(|entry| {
            let path = entry.path();
            if path.is_file() && is_target(&path) && entry.metadata().ok()?.len() <= max_file_bytes {
                Some(path)
            } else {
                None
            }
        })
        .collect::<Vec<_>>();
    paths.sort();
    paths.truncate(max_files);
    paths.into_iter().map(|path| {
        fs::read_to_string(&path).map(|text| StructuralDocument {
            path: path.to_string_lossy().to_string(),
            text,
        })
    }).collect()
}

fn state_path_for(file: &Path) -> PathBuf {
    let root = file.parent().unwrap_or_else(|| Path::new("."));
    let key = blake3::hash(root.to_string_lossy().as_bytes()).to_hex().to_string();
    std::env::temp_dir().join("shintoghi").join(format!("{key}.json"))
}

fn load_json<T: for<'de> Deserialize<'de> + Default>(path: &Path) -> T {
    fs::read_to_string(path).ok()
        .and_then(|text| serde_json::from_str(&text).ok())
        .unwrap_or_default()
}

fn save_json<T: Serialize>(path: &Path, value: &T) -> io::Result<()> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    fs::write(path, serde_json::to_string_pretty(value).unwrap_or_else(|_| "{}".to_string()))
}

fn locked_state_file(path: &Path) -> io::Result<File> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    let lock_path = path.with_extension("lock");
    let file = File::create(lock_path)?;
    file.lock_exclusive()?;
    Ok(file)
}

fn now_seconds() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs()
}

fn analyze_file(args: &CommonFileArgs) -> Result<CliVerdict, String> {
    let file = args.file.canonicalize().map_err(|error| error.to_string())?;
    let directory = file.parent().ok_or("file has no parent directory")?;
    let mut documents = documents_for(directory, args.max_reference_files, args.max_file_bytes)
        .map_err(|error| error.to_string())?;
    let file_string = file.to_string_lossy().to_string();
    if !documents.iter().any(|document| document.path == file_string) {
        let text = fs::read_to_string(&file).map_err(|error| error.to_string())?;
        documents.push(StructuralDocument { path: file_string.clone(), text });
    }
    let options = AnalysisOptions {
        dimensions: 256,
        min_reference_files: args.min_reference_files,
        rank: args.rank,
        alpha: args.alpha,
    };
    let verdict = analyze_structural_documents(&documents, &file_string, &options)?;
    let state_path = args.state.clone().unwrap_or_else(|| state_path_for(&file));
    let state_lock = locked_state_file(&state_path).map_err(|error| error.to_string())?;
    let mut state: LoopState = load_json(&state_path);
    let now = now_seconds();
    let previous = state.files.get(&file_string).cloned().filter(|record| {
        record.updated_at == 0 || now.saturating_sub(record.updated_at) <= LOOP_STATE_TTL_SECONDS
    });
    let repeated_outlier = verdict.verdict == Verdict::Outlier
        && previous.as_ref().is_some_and(|record| record.content_hash == verdict.content_hash);
    let loop_guard = if repeated_outlier {
        "suppressed-repeated-content".to_string()
    } else if verdict.verdict == Verdict::Outlier {
        "blocked-once".to_string()
    } else {
        "none".to_string()
    };
    let attempts = if repeated_outlier {
        previous.map(|record| record.attempts + 1).unwrap_or(1)
    } else if verdict.verdict == Verdict::Outlier {
        1
    } else {
        0
    };
    state.files.insert(file_string, LoopRecord {
        content_hash: verdict.content_hash.clone(),
        attempts,
        updated_at: now,
    });
    save_json(&state_path, &state).map_err(|error| error.to_string())?;
    state_lock.unlock().map_err(|error| error.to_string())?;
    Ok(CliVerdict { verdict, loop_guard })
}

fn exit_for(verdict: &CliVerdict) -> i32 {
    if verdict.verdict.verdict == Verdict::Outlier && verdict.loop_guard == "blocked-once" {
        2
    } else {
        0
    }
}

fn print_json(value: &impl Serialize) {
    println!("{}", serde_json::to_string(value).unwrap_or_else(|_| "{}".to_string()));
}

fn run_scan(directory: &Path, max_files: usize, args: &CommonFileArgs) -> Result<Vec<CliVerdict>, String> {
    let documents = documents_for(directory, max_files, args.max_file_bytes).map_err(|error| error.to_string())?;
    let mut results = Vec::new();
    for document in &documents {
        let common = CommonFileArgs {
            file: PathBuf::from(&document.path),
            max_reference_files: args.max_reference_files,
            max_file_bytes: args.max_file_bytes,
            min_reference_files: args.min_reference_files,
            rank: args.rank,
            alpha: args.alpha,
            state: args.state.clone(),
        };
        results.push(analyze_file(&common)?);
    }
    Ok(results)
}

fn mcp_response(id: Value, result: Value) -> Value {
    json!({ "jsonrpc": "2.0", "id": id, "result": result })
}

fn mcp_error(id: Value, code: i32, message: impl Into<String>) -> Value {
    json!({ "jsonrpc": "2.0", "id": id, "error": { "code": code, "message": message.into() } })
}

fn candidate_rank(args: &Value) -> Result<Value, String> {
    #[derive(Deserialize)]
    struct RankArgs {
        target_dir: String,
        candidates: Vec<CandidateInput>,
        #[serde(default = "default_min_refs")]
        min_reference_files: usize,
        #[serde(default = "default_rank")]
        rank: usize,
        #[serde(default = "default_alpha")]
        alpha: f64,
        state: Option<String>,
    }
    fn default_min_refs() -> usize { 3 }
    fn default_rank() -> usize { 3 }
    fn default_alpha() -> f64 { 0.05 }

    let args: RankArgs = serde_json::from_value(args.clone()).map_err(|error| error.to_string())?;
    if args.candidates.is_empty() {
        return Err("candidates must not be empty".to_string());
    }
    if args.candidates.len() > MAX_CANDIDATES {
        return Err(format!("candidates exceed limit of {MAX_CANDIDATES}"));
    }
    for candidate in &args.candidates {
        if candidate.id.is_empty() || candidate.id.len() > 100 {
            return Err("candidate id must contain 1 to 100 bytes".to_string());
        }
        if candidate.text.len() > MAX_CANDIDATE_BYTES {
            return Err(format!("candidate {} exceeds {MAX_CANDIDATE_BYTES} bytes", candidate.id));
        }
        if candidate.strategy.len() > 100 {
            return Err("candidate strategy must be at most 100 bytes".to_string());
        }
    }
    let directory = PathBuf::from(&args.target_dir);
    let documents = documents_for(&directory, 40, 200_000).map_err(|error| error.to_string())?;
    let state_path = args.state.map(PathBuf::from).unwrap_or_else(|| {
        std::env::temp_dir().join("shintoghi").join(format!("bandit-{}.json", blake3::hash(directory.to_string_lossy().as_bytes()).to_hex()))
    });
    let state_lock = locked_state_file(&state_path).map_err(|error| error.to_string())?;
    let mut state: BanditState = load_json(&state_path);
    let mut ranked = Vec::new();
    let options = AnalysisOptions {
        dimensions: 256,
        min_reference_files: args.min_reference_files,
        rank: args.rank,
        alpha: args.alpha,
    };
    let total_trials = state.strategies.values().map(|stats| stats.count).sum::<u64>().max(1) as f64;
    for candidate in args.candidates {
        let path = directory.join(format!(".shintoghi-candidate-{}", candidate.id));
        let mut candidate_documents = documents.clone();
        candidate_documents.push(StructuralDocument {
            path: path.to_string_lossy().to_string(),
            text: candidate.text,
        });
        let verdict = analyze_structural_documents(&candidate_documents, &path.to_string_lossy(), &options)?;
        let reward = (1.0 - verdict.residual).clamp(0.0, 1.0);
        let strategy = if candidate.strategy.is_empty() { "default".to_string() } else { candidate.strategy.clone() };
        let stats = state.strategies.entry(strategy.clone()).or_default();
        stats.count += 1;
        stats.reward_total += reward;
        let average = stats.reward_total / stats.count as f64;
        let exploration = (2.0 * total_trials.ln() / stats.count as f64).sqrt();
        ranked.push(RankedCandidate { id: candidate.id, strategy, verdict, reward, ucb_score: average + exploration });
    }
    ranked.sort_by(|left, right| right.ucb_score.partial_cmp(&left.ucb_score).unwrap_or(Ordering::Equal));
    save_json(&state_path, &state).map_err(|error| error.to_string())?;
    state_lock.unlock().map_err(|error| error.to_string())?;
    Ok(json!({ "ranked": ranked, "statePath": state_path.to_string_lossy() }))
}

fn handle_mcp(request: Value) -> Value {
    let id = request.get("id").cloned().unwrap_or(Value::Null);
    let Some(method) = request.get("method").and_then(Value::as_str) else {
        return mcp_error(id, -32600, "invalid request");
    };
    match method {
        "initialize" => mcp_response(id, json!({
            "protocolVersion": "2025-06-18",
            "capabilities": { "tools": {} },
            "serverInfo": { "name": "shintoghi", "version": env!("CARGO_PKG_VERSION") }
        })),
        "tools/list" => mcp_response(id, json!({ "tools": [
            { "name": "verify_file", "description": "Check one file against structural peers", "inputSchema": {
                "type": "object", "properties": { "file": { "type": "string" } }, "required": ["file"]
            } },
            { "name": "verify_and_rank_candidates", "description": "Rank candidate implementations using residual reward and UCB1", "inputSchema": {
                "type": "object", "properties": {
                    "target_dir": { "type": "string" },
                    "candidates": {
                        "type": "array",
                        "items": {
                            "type": "object",
                            "properties": {
                                "id": { "type": "string" },
                                "text": { "type": "string" },
                                "strategy": { "type": "string" }
                            },
                            "required": ["id", "text"]
                        }
                    }
                }, "required": ["target_dir", "candidates"]
            } }
        ] })),
        "tools/call" => {
            let Some(params) = request.get("params") else { return mcp_error(id, -32602, "missing params"); };
            let Some(name) = params.get("name").and_then(Value::as_str) else { return mcp_error(id, -32602, "missing tool name"); };
            let arguments = params.get("arguments").cloned().unwrap_or(json!({}));
            let result = match name {
                "verify_file" => arguments.get("file").and_then(Value::as_str).ok_or("file is required".to_string())
                    .and_then(|file| analyze_file(&CommonFileArgs {
                        file: PathBuf::from(file),
                        max_reference_files: arguments.get("max_reference_files").and_then(Value::as_u64).unwrap_or(40) as usize,
                        max_file_bytes: arguments.get("max_file_bytes").and_then(Value::as_u64).unwrap_or(200_000),
                        min_reference_files: arguments.get("min_reference_files").and_then(Value::as_u64).unwrap_or(3) as usize,
                        rank: arguments.get("rank").and_then(Value::as_u64).unwrap_or(3) as usize,
                        alpha: arguments.get("alpha").and_then(Value::as_f64).unwrap_or(0.05),
                        state: arguments.get("state").and_then(Value::as_str).map(PathBuf::from),
                    }).map(|verdict| serde_json::to_value(verdict).unwrap_or(Value::Null))),
                "verify_and_rank_candidates" => candidate_rank(&arguments),
                _ => Err(format!("unknown tool {name}")),
            };
            match result {
                Ok(value) => mcp_response(id, json!({ "content": [{ "type": "text", "text": value.to_string() }], "structuredContent": value })),
                Err(error) => mcp_error(id, -32000, error),
            }
        }
        "notifications/initialized" => Value::Null,
        _ => mcp_error(id, -32601, format!("method not found: {method}")),
    }
}

fn run_mcp() -> io::Result<()> {
    let stdin = io::stdin();
    for line in stdin.lock().lines() {
        let line = line?;
        if line.trim().is_empty() { continue; }
        let response = serde_json::from_str::<Value>(&line)
            .map(handle_mcp)
            .unwrap_or_else(|error| mcp_error(Value::Null, -32700, error.to_string()));
        if !response.is_null() {
            io::stdout().write_all(format!("{response}\n").as_bytes())?;
            io::stdout().flush()?;
        }
    }
    Ok(())
}

fn main() {
    let cli = Cli::parse();
    let exit_code = match cli.command {
        Commands::CheckFile(args) | Commands::Verify(args) => match analyze_file(&args) {
            Ok(verdict) => {
                let exit_code = exit_for(&verdict);
                print_json(&verdict);
                exit_code
            }
            Err(error) => {
                print_json(&json!({ "verdict": "error", "action": "ABSTAIN", "error": error }));
                1
            }
        },
        Commands::Scan { directory, max_reference_files, max_file_bytes, max_files, min_reference_files, rank, alpha } => {
            let args = CommonFileArgs {
                file: PathBuf::new(),
                max_reference_files,
                max_file_bytes,
                min_reference_files,
                rank,
                alpha,
                state: None,
            };
            match run_scan(&directory, max_files, &args) {
                Ok(verdicts) => { print_json(&verdicts); 0 }
                Err(error) => { print_json(&json!({ "verdict": "error", "action": "ABSTAIN", "error": error })); 1 }
            }
        }
        Commands::Mcp => match run_mcp() {
            Ok(()) => 0,
            Err(error) => { eprintln!("Code Guard MCP failed: {error}"); 1 }
        },
    };
    std::process::exit(exit_code);
}
