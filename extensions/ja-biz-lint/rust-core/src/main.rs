use ja_biz_lint_core::{analyze_pptx_bytes, analyze_text_with_options, attach_baseline_diff, autofix_bold, extract_pptx_text, lint_corpus_documents, lint_storyline_text, pptx_storyline_design, validate_slide_run as validate_slide_run_contract, Allowance, CorpusDocument, CorpusTerm, LintOptions, LintProfile, SlideRunInput};
use rmcp::{
    ErrorData as McpError,
    ServerHandler,
    handler::server::{tool::ToolRouter, wrapper::Parameters},
    model::{CallToolResult, Content, Implementation, ServerCapabilities, ServerInfo},
    tool, tool_handler, tool_router,
    transport::stdio,
    ServiceExt,
};
use schemars::JsonSchema;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    env, fs,
    io::Write,
    path::{Component, Path, PathBuf},
};

mod rewrite;

#[derive(Debug, Clone, Deserialize, JsonSchema)]
pub struct LintRequest {
    #[serde(default)]
    pub text: Option<String>,
    #[serde(default)]
    pub file_path: Option<String>,
    #[serde(default)]
    pub profile: Option<LintProfile>,
    #[serde(default)]
    pub disabled_rules: Option<Vec<String>>,
    #[serde(default)]
    pub custom_dictionary: Option<Vec<String>>,
    #[serde(default)]
    pub allow: Option<Vec<AllowRequest>>,
    #[serde(default)]
    pub original: Option<String>,
    #[serde(default)]
    pub original_path: Option<String>,
    #[serde(default)]
    pub vocabulary_path: Option<String>,
    #[serde(default)]
    pub vocabulary_preset: Option<String>,
    #[serde(default)]
    pub baseline_report: Option<serde_json::Value>,
    #[serde(default)]
    pub baseline_path: Option<String>,
}

#[derive(Debug, Clone, Deserialize, JsonSchema)]
pub struct AllowRequest {
    pub term: String,
    pub reason: String,
    #[serde(default)]
    pub path: Option<String>,
    #[serde(default)]
    pub original: Option<String>,
    #[serde(default)]
    pub source_sha256: Option<String>,
}

#[derive(Debug, Clone, Deserialize, JsonSchema)]
pub struct WriteRequest {
    pub path: String,
    pub content: String,
    #[serde(default)]
    pub overwrite: bool,
    #[serde(default)]
    pub profile: Option<LintProfile>,
    #[serde(default)]
    pub disabled_rules: Option<Vec<String>>,
    #[serde(default)]
    pub custom_dictionary: Option<Vec<String>>,
    #[serde(default)]
    pub original: Option<String>,
    #[serde(default)]
    pub original_path: Option<String>,
    #[serde(default)]
    pub allow: Option<Vec<AllowRequest>>,
    #[serde(default)]
    pub vocabulary_path: Option<String>,
    #[serde(default)]
    pub vocabulary_preset: Option<String>,
    #[serde(default)]
    pub baseline_report: Option<serde_json::Value>,
    #[serde(default)]
    pub baseline_path: Option<String>,
}

#[derive(Debug, Clone, Deserialize, JsonSchema)]
pub struct ProtectedValue {
    pub label: String,
    pub value: String,
}

#[derive(Debug, Clone, Deserialize, JsonSchema)]
pub struct RewriteRequest {
    #[serde(default)]
    pub original: Option<String>,
    #[serde(default)]
    pub rewritten: Option<String>,
    #[serde(default)]
    pub original_path: Option<String>,
    #[serde(default)]
    pub rewritten_path: Option<String>,
    #[serde(default)]
    pub protected_values: Option<Vec<ProtectedValue>>,
}

#[derive(Debug, Clone, Deserialize, JsonSchema)]
pub struct StorylineRequest {
    #[serde(default)]
    pub text: Option<String>,
    #[serde(default)]
    pub file_path: Option<String>,
    #[serde(default)]
    pub design: Option<serde_json::Value>,
    #[serde(default)]
    pub design_path: Option<String>,
    #[serde(default)]
    pub pptx_path: Option<String>,
}

#[derive(Debug, Clone, Deserialize, JsonSchema)]
pub struct CorpusTermRequest {
    pub preferred: String,
    #[serde(default)]
    pub variants: Vec<String>,
}

#[derive(Debug, Clone, Deserialize, JsonSchema)]
pub struct CorpusRequest {
    pub paths: Vec<String>,
    #[serde(default)]
    pub terms: Option<Vec<CorpusTermRequest>>,
}

#[derive(Debug, Serialize)]
struct WriteLog {
    time: String,
    path: String,
    status: &'static str,
    sha256: String,
    blocking: usize,
    advisory: usize,
    allowed: Vec<AllowedLog>,
}

#[derive(Debug, Serialize)]
struct AllowedLog {
    term: String,
    reason: String,
}

fn validate_vocabulary_preset(preset: &Option<String>) -> Result<(), McpError> {
    if preset.as_deref().is_some_and(|value| value != "slide-business-ja") {
        return Err(McpError::invalid_params(
            "vocabulary_preset は slide-business-ja を指定する",
            None,
        ));
    }
    Ok(())
}

fn load_baseline_report(report: Option<&serde_json::Value>, path: Option<&str>) -> Result<Option<serde_json::Value>, McpError> {
    match (report, path) {
        (Some(_), Some(_)) => Err(McpError::invalid_params("baseline_report と baseline_path は同時に指定しない", None)),
        (Some(value), None) => Ok(Some(value.clone())),
        (None, Some(path)) => {
            let text = read_text_safe(path)?;
            serde_json::from_str(&text)
                .map(Some)
                .map_err(|error| McpError::invalid_params(format!("baseline_path はlint reportのJSONが必要: {error}"), None))
        }
        (None, None) => Ok(None),
    }
}

fn canonical_roots() -> Result<Vec<PathBuf>, McpError> {
    let mut roots = Vec::new();
    let configured = env::var_os("JA_BIZ_LINT_ROOTS");
    if let Some(value) = configured {
        if value.is_empty() { return Err(McpError::invalid_params("JA_BIZ_LINT_ROOTS にルートがない", None)); }
        for root in env::split_paths(&value) {
            let absolute = if root.is_absolute() { root } else { env::current_dir().unwrap_or_default().join(root) };
            let canonical = fs::canonicalize(&absolute)
                .map_err(|error| McpError::invalid_params(format!("無効な JA_BIZ_LINT_ROOTS: {}", error), None))?;
            roots.push(canonical);
        }
    } else {
        roots.push(fs::canonicalize(env::current_dir().unwrap_or_else(|_| PathBuf::from(".")))
            .map_err(|error| McpError::internal_error(error.to_string(), None))?);
    }
    if roots.is_empty() {
        return Err(McpError::invalid_params("JA_BIZ_LINT_ROOTS にルートがない", None));
    }
    Ok(roots)
}

fn is_within(path: &Path, root: &Path) -> bool {
    path.starts_with(root)
}

fn safe_path(input: &str, for_write: bool) -> Result<PathBuf, McpError> {
    if input.trim().is_empty() {
        return Err(McpError::invalid_params("path を絶対パスで指定する", None));
    }
    let requested = PathBuf::from(input);
    if for_write {
        if let Ok(metadata) = fs::symlink_metadata(&requested) {
            if metadata.file_type().is_symlink() {
                return Err(McpError::invalid_params("シンボリックリンクへの書込みは拒否した", None));
            }
        }
    }
    if !requested.is_absolute() {
        return Err(McpError::invalid_params("path を絶対パスで指定する", None));
    }
    if requested.components().any(|component| matches!(component, Component::ParentDir)) {
        return Err(McpError::invalid_params("許可されたフォルダーの外には読み書きしない", None));
    }

    let real = if requested.exists() {
        fs::canonicalize(&requested)
            .map_err(|error| McpError::invalid_params(error.to_string(), None))?
    } else {
        let mut existing = requested.as_path();
        let mut missing = Vec::new();
        while !existing.exists() {
            if let Some(name) = existing.file_name() { missing.push(name.to_os_string()); }
            let Some(parent) = existing.parent() else { break; };
            existing = parent;
        }
        let mut real = fs::canonicalize(existing)
            .map_err(|error| McpError::invalid_params(error.to_string(), None))?;
        for name in missing.iter().rev() { real.push(name); }
        real
    };

    let roots = canonical_roots()?;
    if !roots.iter().any(|root| is_within(&real, root)) {
        return Err(McpError::invalid_params(format!("許可されたフォルダーの外には読み書きしない: {}", requested.display()), None));
    }
    if for_write {
        match real.extension().and_then(|value| value.to_str()).map(str::to_ascii_lowercase).as_deref() {
            Some("md") | Some("txt") => {}
            _ => return Err(McpError::invalid_params("書き出せる拡張子は .md、.txt に限る", None)),
        }
    }
    Ok(real)
}

pub(crate) fn read_text_safe(input: &str) -> Result<String, McpError> {
    let path = safe_path(input, false)?;
    fs::read_to_string(path).map_err(|error| McpError::internal_error(error.to_string(), None))
}

fn record_write(path: &Path, status: ja_biz_lint_core::LintStatus, report: &ja_biz_lint_core::LintReport, content: &str) -> Result<(), String> {
    let Some(log) = env::var_os("JA_BIZ_LINT_LOG") else { return Ok(()) };
    let digest = format!("{:x}", Sha256::digest(content.as_bytes()));
    let time = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|value| value.as_secs()).unwrap_or(0);
    let entry = WriteLog {
        time: format!("{time}"),
        path: path.display().to_string(),
        status: match status { ja_biz_lint_core::LintStatus::Pass => "pass", ja_biz_lint_core::LintStatus::Reject => "reject" },
        sha256: digest,
        blocking: report.blocking.len(),
        advisory: report.advisory.len(),
        allowed: report.allowed_terms.iter().map(|item| AllowedLog { term: item.term.clone(), reason: item.reason.clone() }).collect(),
    };
    let mut file = fs::OpenOptions::new().create(true).append(true).open(log)
        .map_err(|error| format!("ログ保存に失敗: {error}"))?;
    let line = serde_json::to_string(&entry).map_err(|error| format!("ログ保存に失敗: {error}"))?;
    writeln!(file, "{line}").map_err(|error| format!("ログ保存に失敗: {error}"))?;
    Ok(())
}

async fn write_document(request: WriteRequest) -> Result<CallToolResult, McpError> {
    if request.content.trim().is_empty() {
        return Err(McpError::invalid_params("content に本文を指定する", None));
    }
    validate_vocabulary_preset(&request.vocabulary_preset)?;
    let baseline = load_baseline_report(request.baseline_report.as_ref(), request.baseline_path.as_deref())?;
    let path = safe_path(&request.path, true)?;
    let exists = path.exists();
    if exists && !request.overwrite {
        return Err(McpError::invalid_params(format!("既にファイルがある。上書きするなら overwrite: true を指定する: {}", path.display()), None));
    }

    let (original, source_path, source_sha256) = if let Some(original_path) = request.original_path.as_deref() {
        let original_path = safe_path(original_path, false)?;
        let bytes = fs::read(&original_path).map_err(|error| McpError::internal_error(error.to_string(), None))?;
        let text = String::from_utf8(bytes.clone())
            .map_err(|error| McpError::invalid_params(format!("original_path はUTF-8本文が必要: {error}"), None))?;
        (Some(text), Some(original_path.to_string_lossy().into_owned()), Some(format!("{:x}", Sha256::digest(&bytes))))
    } else if let Some(text) = request.original {
        (Some(text), None, None)
    } else if exists {
        let bytes = fs::read(&path).map_err(|error| McpError::internal_error(error.to_string(), None))?;
        let text = String::from_utf8(bytes.clone())
            .map_err(|error| McpError::invalid_params(format!("保存先はUTF-8本文が必要: {error}"), None))?;
        (Some(text), Some(path.to_string_lossy().into_owned()), Some(format!("{:x}", Sha256::digest(&bytes))))
    } else { (None, None, None) };

    let (fixed_text, fixed_count) = autofix_bold(&request.content);
    let mut options = LintOptions { original: original.clone(), ..LintOptions::default() };
    if let Some(profile) = request.profile { options.profile = profile; }
    if let Some(rules) = request.disabled_rules { options.disabled_rules.extend(rules); }
    if let Some(words) = request.custom_dictionary { options.custom_dictionary.extend(words); }
    if let Some(allow) = request.allow {
        options.allow = allow.into_iter().map(|item| Allowance {
            term: item.term,
            reason: item.reason,
            path: item.path,
            original: item.original,
            source_sha256: item.source_sha256,
        }).collect();
    }
    options.vocabulary_path = match request.vocabulary_path {
        Some(path) => Some(safe_path(&path, false)?.to_string_lossy().into_owned()),
        None => None,
    };
    options.vocabulary_preset = request.vocabulary_preset;
    options.source_path = source_path;
    options.source_sha256 = source_sha256;
    let mut report = analyze_text_with_options(&fixed_text, &options)
        .map_err(|error| McpError::internal_error(error, None))?;
    if let Some(baseline) = baseline.as_ref() {
        attach_baseline_diff(&mut report, baseline)
            .map_err(|error| McpError::invalid_params(error, None))?;
    }

    if report.status == ja_biz_lint_core::LintStatus::Reject {
        let log_error = record_write(&path, report.status, &report, &fixed_text).err();
        let json = serde_json::to_string_pretty(&report).unwrap_or_else(|_| "{}".to_string());
        let log_text = log_error.map(|error| format!("\n{error}")).unwrap_or_default();
        let mut result = CallToolResult::success(vec![Content::text(format!("保存していない。\n{json}{log_text}"))]);
        result.is_error = Some(true);
        return Ok(result);
    }

    if let Some(parent) = path.parent() { fs::create_dir_all(parent).map_err(|error| McpError::internal_error(error.to_string(), None))?; }
    let parent = path.parent().unwrap_or(Path::new("."));
    let nonce = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|value| value.as_nanos()).unwrap_or(0);
    let temp = parent.join(format!(".ja-biz-lint-{}-{nonce}.tmp", std::process::id()));
    {
        let mut file = fs::OpenOptions::new().write(true).create_new(true).open(&temp)
            .map_err(|error| McpError::internal_error(format!("保存用一時ファイルに失敗: {error}"), None))?;
        file.write_all(fixed_text.as_bytes()).map_err(|error| McpError::internal_error(format!("保存用一時ファイルに失敗: {error}"), None))?;
        file.sync_all().map_err(|error| McpError::internal_error(format!("保存用一時ファイルに失敗: {error}"), None))?;
    }
    if request.overwrite {
        if path.exists() { fs::remove_file(&path).map_err(|error| McpError::internal_error(error.to_string(), None))?; }
        fs::rename(&temp, &path).map_err(|error| { let _ = fs::remove_file(&temp); McpError::internal_error(error.to_string(), None) })?;
    } else {
        fs::hard_link(&temp, &path).map_err(|error| { let _ = fs::remove_file(&temp); McpError::invalid_params(format!("保存先が競合した: {error}"), None) })?;
        let _ = fs::remove_file(&temp);
    }
    let log_error = record_write(&path, report.status, &report, &fixed_text).err();

    let mut response = serde_json::to_string_pretty(&report).unwrap_or_else(|_| "{}".to_string());
    if fixed_count > 0 { response.push_str(&format!("\n表示されない太字を{}か所自動で直した", fixed_count)); }
    if let Some(error) = log_error { response.push_str(&format!("\n{error}")); }
    if let Some(before) = original.as_ref() {
        let old_normal = before.replace("  ", " ").trim().to_string();
        let new_normal = fixed_text.trim().to_string();
        if old_normal != new_normal { response.push_str("\n原文との差分を確認する必要がある"); }
    }
    Ok(CallToolResult::success(vec![Content::text(format!("保存した: {}\n{}", path.display(), response))]))
}

#[derive(Clone)]
pub struct JaBizLintServer {
    tool_router: ToolRouter<Self>,
}

#[tool_router]
impl JaBizLintServer {
    fn new() -> Self {
        Self { tool_router: Self::tool_router() }
    }

    #[tool(name = "lint_japanese", description = "Lint Japanese text and return pass/reject status, blocking and advisory diagnostics")]
    async fn lint_japanese(&self, Parameters(request): Parameters<LintRequest>) -> Result<CallToolResult, McpError> {
        validate_vocabulary_preset(&request.vocabulary_preset)?;
        let baseline = load_baseline_report(request.baseline_report.as_ref(), request.baseline_path.as_deref())?;
        let (text, pptx, source_path, source_sha256) = if let Some(text) = request.text {
            (Some(text), None, None, None)
        } else if let Some(file_path) = request.file_path {
            let path = safe_path(&file_path, false)?;
            let bytes = fs::read(&path).map_err(|error| McpError::internal_error(error.to_string(), None))?;
            let hash = format!("{:x}", Sha256::digest(&bytes));
            let source_path = path.to_string_lossy().into_owned();
            if path.extension().and_then(|value| value.to_str()).is_some_and(|value| value.eq_ignore_ascii_case("pptx")) {
                (None, Some(bytes), Some(source_path), Some(hash))
            } else {
                let text = String::from_utf8(bytes)
                    .map_err(|error| McpError::invalid_params(format!("file_path はUTF-8本文が必要: {error}"), None))?;
                (Some(text), None, Some(source_path), Some(hash))
            }
        } else {
            return Err(McpError::invalid_params("text or file_path is required", None));
        };

        let mut options = LintOptions::default();
        if let Some(profile) = request.profile { options.profile = profile; }
        if let Some(rules) = request.disabled_rules { options.disabled_rules.extend(rules); }
        if let Some(words) = request.custom_dictionary { options.custom_dictionary.extend(words); }
        if let Some(allow) = request.allow {
            options.allow = allow.into_iter().map(|item| Allowance {
                term: item.term,
                reason: item.reason,
                path: item.path,
                original: item.original,
                source_sha256: item.source_sha256,
            }).collect();
        }
        if let Some(original_path) = request.original_path {
            options.original = Some(read_text_safe(&original_path)?);
        } else {
            options.original = request.original;
        }
        options.vocabulary_path = if let Some(path) = request.vocabulary_path { Some(safe_path(&path, false)?.to_string_lossy().into_owned()) } else { None };
        options.vocabulary_preset = request.vocabulary_preset;
        options.source_path = source_path;
        options.source_sha256 = source_sha256;

        let mut report = if let Some(bytes) = pptx {
            analyze_pptx_bytes(&bytes, &options)
        } else {
            analyze_text_with_options(text.as_deref().unwrap_or(""), &options)
        }.map_err(|error| McpError::invalid_params(error, None))?;
        if let Some(baseline) = baseline.as_ref() {
            attach_baseline_diff(&mut report, baseline)
                .map_err(|error| McpError::invalid_params(error, None))?;
        }
        let json = serde_json::to_string_pretty(&report)
            .map_err(|error| McpError::internal_error(error.to_string(), None))?;
        Ok(CallToolResult::success(vec![Content::text(json)]))
    }

    #[tool(name = "write_japanese_document", description = "Japanese document save gate with path safety, lint gate, bold autofix and JSONL logging")]
    async fn write_japanese_document(&self, Parameters(request): Parameters<WriteRequest>) -> Result<CallToolResult, McpError> {
        match write_document(request).await {
            Ok(result) => Ok(result),
            Err(error) => {
                let text = serde_json::to_string(&error).unwrap_or_else(|_| format!("{error:?}"));
                let mut result = CallToolResult::success(vec![Content::text(text)]);
                result.is_error = Some(true);
                Ok(result)
            }
        }
    }

    #[tool(name = "verify_rewrite", description = "Verify that a Japanese rewrite preserves numbers, dates, IDs, negation, conditions and original expressions")]
    async fn verify_rewrite(&self, Parameters(request): Parameters<RewriteRequest>) -> Result<CallToolResult, McpError> {
        match rewrite::verify_request(request) {
            Ok(result) => Ok(result),
            Err(error) => {
                let text = serde_json::to_string(&error).unwrap_or_else(|_| format!("{error:?}"));
                let mut result = CallToolResult::success(vec![Content::text(text)]);
                result.is_error = Some(true);
                Ok(result)
            }
        }
    }

    #[tool(name = "lint_storyline", description = "Validate storyline YAML structure, evidence, calculations, unconfirmed items and optional design or PPTX content tracing")]
    async fn lint_storyline(&self, Parameters(request): Parameters<StorylineRequest>) -> Result<CallToolResult, McpError> {
        let source = match (request.text, request.file_path) {
            (Some(text), None) => text,
            (None, Some(file_path)) => fs::read_to_string(safe_path(&file_path, false)?)
                .map_err(|error| McpError::invalid_params(format!("storylineはUTF-8 YAMLが必要: {error}"), None))?,
            (Some(_), Some(_)) => return Err(McpError::invalid_params("text と file_path は同時に指定しない", None)),
            (None, None) => return Err(McpError::invalid_params("text or file_path is required", None)),
        };
        let design = match (request.design, request.design_path, request.pptx_path) {
            (Some(design), None, None) => Some(design),
            (None, Some(design_path), None) => {
                let bytes = fs::read(safe_path(&design_path, false)?)
                    .map_err(|error| McpError::internal_error(error.to_string(), None))?;
                Some(serde_json::from_slice(&bytes)
                    .map_err(|error| McpError::invalid_params(format!("design_pathはJSONが必要: {error}"), None))?)
            }
            (None, None, Some(pptx_path)) => {
                let bytes = fs::read(safe_path(&pptx_path, false)?)
                    .map_err(|error| McpError::internal_error(error.to_string(), None))?;
                Some(pptx_storyline_design(&bytes).map_err(|error| McpError::invalid_params(error, None))?)
            }
            (None, None, None) => None,
            _ => return Err(McpError::invalid_params("design、design_path、pptx_path は1つだけ指定する", None)),
        };
        let report = lint_storyline_text(&source, design.as_ref())
            .map_err(|error| McpError::invalid_params(error, None))?;
        let json = serde_json::to_string_pretty(&report)
            .map_err(|error| McpError::internal_error(error.to_string(), None))?;
        Ok(CallToolResult::success(vec![Content::text(json)]))
    }

    #[tool(name = "lint_corpus", description = "Compare Markdown, YAML and PPTX for terminology, numeric, date, state and reference inconsistencies")]
    async fn lint_corpus(&self, Parameters(request): Parameters<CorpusRequest>) -> Result<CallToolResult, McpError> {
        if request.paths.len() < 2 {
            return Err(McpError::invalid_params("paths には2件以上の文書を指定する", None));
        }
        let mut seen = std::collections::HashSet::new();
        let mut documents = Vec::new();
        for requested in request.paths {
            let path = safe_path(&requested, false)?;
            if !seen.insert(path.clone()) {
                return Err(McpError::invalid_params(format!("同じ文書が重複している: {}", path.display()), None));
            }
            let extension = path.extension()
                .and_then(|value| value.to_str())
                .map(str::to_ascii_lowercase)
                .unwrap_or_default();
            let bytes = fs::read(&path)
                .map_err(|error| McpError::invalid_params(format!("文書を読めない {}: {error}", path.display()), None))?;
            let (format, text) = match extension.as_str() {
                "md" | "markdown" => ("markdown".to_string(), String::from_utf8(bytes)
                    .map_err(|error| McpError::invalid_params(format!("{} はUTF-8 Markdownが必要: {error}", path.display()), None))?),
                "yaml" | "yml" => ("yaml".to_string(), String::from_utf8(bytes)
                    .map_err(|error| McpError::invalid_params(format!("{} はUTF-8 YAMLが必要: {error}", path.display()), None))?),
                "pptx" => {
                    let text = extract_pptx_text(&bytes)
                        .map_err(|error| McpError::invalid_params(format!("PPTXを抽出できない: {error}"), None))?
                        .into_iter()
                        .map(|paragraph| format!("{}: {}", paragraph.location.source_key(), paragraph.text))
                        .collect::<Vec<_>>()
                        .join("\n");
                    ("pptx".to_string(), text)
                }
                _ => return Err(McpError::invalid_params("Markdown、YAML、PPTXだけを指定する", None)),
            };
            documents.push(CorpusDocument {
                id: path.to_string_lossy().into_owned(),
                format,
                text,
            });
        }
        let terms = request.terms.unwrap_or_default().into_iter()
            .map(|term| CorpusTerm { preferred: term.preferred, variants: term.variants })
            .collect::<Vec<_>>();
        let report = lint_corpus_documents(&documents, &terms);
        let json = serde_json::to_string_pretty(&report)
            .map_err(|error| McpError::internal_error(error.to_string(), None))?;
        Ok(CallToolResult::success(vec![Content::text(json)]))
    }

    #[tool(name = "validate_slide_run", description = "Normalize JA Biz Lint and SLIDEX-RAY reports into content, layout, visual, and human-pending gates")]
    async fn validate_slide_run(&self, Parameters(request): Parameters<SlideRunInput>) -> Result<CallToolResult, McpError> {
        let report = validate_slide_run_contract(request)
            .map_err(|error| McpError::invalid_params(error, None))?;
        let json = serde_json::to_string_pretty(&report)
            .map_err(|error| McpError::internal_error(error.to_string(), None))?;
        Ok(CallToolResult::success(vec![Content::text(json)]))
    }
}

#[tool_handler]
impl ServerHandler for JaBizLintServer {
    fn get_info(&self) -> ServerInfo {
        ServerInfo {
            server_info: Implementation { name: "ja-biz-lint".to_string(), version: "0.6.1".to_string(), ..Default::default() },
            capabilities: ServerCapabilities::builder().enable_tools().build(),
            instructions: Some("日本語文書の作成・修正後に lint_japanese を実行する。status が reject なら blocking を修正し、advisoryを文脈で判断する。再検査では前回reportをbaselineとして渡し、修正で意味を変えない。".to_string()),
            ..Default::default()
        }
    }
}

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    let service = JaBizLintServer::new().serve(stdio()).await?;
    service.waiting().await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn lint_request_uses_mcp_fields() {
        let request: LintRequest = serde_json::from_value(serde_json::json!({
            "text": "確認を行う。確認を行なう。",
            "profile": "business",
            "disabled_rules": ["BIZ-08"],
            "custom_dictionary": ["API"],
            "vocabulary_preset": "slide-business-ja",
            "baseline_report": {"blocking": [], "advisory": []},
        })).unwrap();
        assert_eq!(request.profile, Some(LintProfile::Business));
        assert_eq!(request.disabled_rules.as_ref().unwrap()[0], "BIZ-08");
        assert_eq!(request.vocabulary_preset.as_deref(), Some("slide-business-ja"));
        assert!(request.baseline_report.is_some());
    }

    #[test]
    fn document_purpose_profile_uses_mcp_fields() {
        let request: LintRequest = serde_json::from_value(serde_json::json!({
            "text": "# 目的\n# 課題\n# 提案\n# 効果\n# 根拠\n本文です。",
            "profile": "proposal"
        })).unwrap();
        assert_eq!(request.profile, Some(LintProfile::Proposal));
    }

    #[test]
    fn unknown_vocabulary_preset_is_rejected() {
        let result = validate_vocabulary_preset(&Some("unknown".to_string()));
        assert!(result.is_err());
    }

    #[test]
    fn baseline_report_and_path_are_mutually_exclusive() {
        let report = serde_json::json!({"blocking": [], "advisory": []});
        let result = load_baseline_report(Some(&report), Some("C:\\workspace\\baseline.json"));
        assert!(result.is_err());
    }

    #[test]
    fn write_request_accepts_the_same_lint_options() {
        let request: WriteRequest = serde_json::from_value(serde_json::json!({
            "path": "C:\\workspace\\document.md",
            "content": "本文です。",
            "profile": "technical",
            "disabled_rules": ["BIZ-08"],
            "custom_dictionary": ["API"],
            "vocabulary_path": "C:\\workspace\\vocabulary.md",
            "vocabulary_preset": "slide-business-ja",
            "baseline_path": "C:\\workspace\\baseline.json"
        })).unwrap();
        assert_eq!(request.profile, Some(LintProfile::Technical));
        assert_eq!(request.disabled_rules.as_ref().unwrap()[0], "BIZ-08");
        assert_eq!(request.custom_dictionary.as_ref().unwrap()[0], "API");
        assert_eq!(request.vocabulary_path.as_deref(), Some("C:\\workspace\\vocabulary.md"));
        assert_eq!(request.vocabulary_preset.as_deref(), Some("slide-business-ja"));
        assert_eq!(request.baseline_path.as_deref(), Some("C:\\workspace\\baseline.json"));
    }
}
