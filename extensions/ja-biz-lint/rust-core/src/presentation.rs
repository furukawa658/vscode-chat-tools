use crate::{analyze_text_with_options, DocumentLocation, LintOptions, LintReport};
use quick_xml::events::Event;
use quick_xml::Reader;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::collections::BTreeMap;
use std::io::{Cursor, Read};

const MAX_PPTX_BYTES: u64 = 100 * 1024 * 1024;
const MAX_PART_BYTES: u64 = 5 * 1024 * 1024;
const MAX_EXTRACTED_BYTES: u64 = 20 * 1024 * 1024;
const MAX_ARCHIVE_FILES: usize = 5_000;

#[derive(Debug)]
struct ExtractedPart {
    location: DocumentLocation,
    paragraphs: Vec<String>,
}

fn parse_part_name(name: &str) -> Option<(usize, &'static str)> {
    for (prefix, container) in [
        ("ppt/slides/slide", "slide"),
        ("ppt/notesSlides/notesSlide", "notes"),
    ] {
        if let Some(number) = name.strip_prefix(prefix).and_then(|value| value.strip_suffix(".xml")) {
            if let Ok(slide) = number.parse::<usize>() {
                return Some((slide, container));
            }
        }
    }
    None
}

fn extract_paragraphs(xml: &[u8]) -> Result<Vec<String>, String> {
    let mut reader = Reader::from_reader(xml);
    let mut buffer = Vec::new();
    let mut paragraphs = Vec::new();
    let mut paragraph: Option<Vec<String>> = None;

    loop {
        match reader.read_event_into(&mut buffer) {
            Ok(Event::Start(element)) => {
                match element.local_name().as_ref() {
                    b"p" => paragraph = Some(Vec::new()),
                    b"br" => {
                        if let Some(parts) = paragraph.as_mut() {
                            parts.push(" ".to_string());
                        }
                    }
                    _ => {}
                }
            }
            Ok(Event::Empty(element)) => {
                match element.local_name().as_ref() {
                    b"p" => paragraphs.push(String::new()),
                    b"br" => {
                        if let Some(parts) = paragraph.as_mut() {
                            parts.push(" ".to_string());
                        }
                    }
                    _ => {}
                }
            }
            Ok(Event::Text(text)) => {
                if let Some(parts) = paragraph.as_mut() {
                    let value = text.xml_content()
                        .map_err(|error| format!("PPTX XMLの文字を読めない: {error}"))?;
                    let value = quick_xml::escape::unescape(&value)
                        .map_err(|error| format!("PPTX XMLの文字参照を読めない: {error}"))?;
                    if !value.trim().is_empty() {
                        parts.push(value.into_owned());
                    }
                }
            }
            Ok(Event::GeneralRef(reference)) => {
                if let Some(parts) = paragraph.as_mut() {
                    let name = reference.decode()
                        .map_err(|error| format!("PPTX XMLの文字参照名を読めない: {error}"))?;
                    let escaped = format!("&{};", name);
                    let value = quick_xml::escape::unescape(&escaped)
                        .map_err(|error| format!("PPTX XMLの文字参照を読めない: {error}"))?;
                    parts.push(value.into_owned());
                }
            }
            Ok(Event::CData(text)) => {
                if let Some(parts) = paragraph.as_mut() {
                    let value = String::from_utf8(text.into_inner().to_vec())
                        .map_err(|error| format!("PPTX XMLのCDATAを読めない: {error}"))?;
                    if !value.trim().is_empty() {
                        parts.push(value);
                    }
                }
            }
            Ok(Event::End(element)) => {
                if element.local_name().as_ref() == b"p" {
                    if let Some(parts) = paragraph.take() {
                        paragraphs.push(parts.join(""));
                    }
                }
            }
            Ok(Event::Eof) => break,
            Ok(_) => {}
            Err(error) => return Err(format!("PPTX XMLを解析できない: {error}")),
        }
        buffer.clear();
    }
    Ok(paragraphs)
}

fn extract_parts(bytes: &[u8]) -> Result<Vec<ExtractedPart>, String> {
    if bytes.len() as u64 > MAX_PPTX_BYTES {
        return Err("PPTXが上限100MBを超えている".to_string());
    }
    let mut archive = zip::ZipArchive::new(Cursor::new(bytes))
        .map_err(|error| format!("PPTXのZIP構造を読めない: {error}"))?;
    if archive.len() > MAX_ARCHIVE_FILES {
        return Err("PPTXのZIP内ファイル数が上限5000件を超えている".to_string());
    }

    let mut extracted_bytes = 0_u64;
    let mut parts = Vec::new();
    for index in 0..archive.len() {
        let mut file = archive.by_index(index)
            .map_err(|error| format!("PPTXのZIP項目を読めない: {error}"))?;
        let name = file.name()
            .map_err(|error| format!("PPTXのZIP項目名を読めない: {error}"))?
            .into_owned();
        let Some((slide, container)) = parse_part_name(&name) else {
            continue;
        };
        if file.size() > MAX_PART_BYTES {
            return Err(format!("PPTXの{}が上限5MBを超えている", name));
        }
        extracted_bytes = extracted_bytes.saturating_add(file.size());
        if extracted_bytes > MAX_EXTRACTED_BYTES {
            return Err("PPTX本文の展開量が上限20MBを超えている".to_string());
        }
        let mut xml = Vec::new();
        file.read_to_end(&mut xml)
            .map_err(|error| format!("PPTXの{}を展開できない: {error}", name))?;
        parts.push(ExtractedPart {
            location: DocumentLocation {
                slide,
                container: container.to_string(),
                part: name,
                paragraph: 0,
            },
            paragraphs: extract_paragraphs(&xml)?,
        });
    }

    if !parts.iter().any(|part| part.location.container == "slide") {
        return Err("PPTXにppt/slides/slideN.xmlがない".to_string());
    }
    parts.sort_by_key(|part| (part.location.slide, part.location.container != "slide"));
    Ok(parts)
}

#[derive(Debug, Clone)]
pub struct PresentationParagraph {
    pub location: DocumentLocation,
    pub text: String,
}

pub fn extract_pptx_text(bytes: &[u8]) -> Result<Vec<PresentationParagraph>, String> {
    let mut paragraphs = Vec::new();
    for part in extract_parts(bytes)? {
        for (index, paragraph) in part.paragraphs.into_iter().enumerate() {
            if paragraph.trim().is_empty() {
                continue;
            }
            paragraphs.push(PresentationParagraph {
                location: DocumentLocation { paragraph: index + 1, ..part.location.clone() },
                text: paragraph.replace(['\r', '\n'], " "),
            });
        }
    }
    Ok(paragraphs)
}

pub fn pptx_storyline_design(bytes: &[u8]) -> Result<Value, String> {
    let mut grouped: BTreeMap<usize, Vec<String>> = BTreeMap::new();
    for paragraph in extract_pptx_text(bytes)? {
        grouped.entry(paragraph.location.slide).or_default().push(paragraph.text);
    }
    let slides = grouped.into_iter().map(|(number, texts)| {
        let title = texts.first().cloned().unwrap_or_else(|| format!("slide-{number}"));
        json!({ "title": title, "body": texts.join(" "), "speaker_notes": "" })
    }).collect::<Vec<_>>();
    Ok(json!({ "slides": slides }))
}

pub fn analyze_pptx_bytes(bytes: &[u8], options: &LintOptions) -> Result<LintReport, String> {
    let mut lines = Vec::new();
    let mut locations = Vec::new();
    for paragraph in extract_pptx_text(bytes)? {
        lines.push(paragraph.text);
        locations.push(paragraph.location);
    }

    let mut lint_options = options.clone();
    lint_options.source_sha256 = Some(format!("{:x}", Sha256::digest(bytes)));
    for (index, location) in locations.iter().enumerate() {
        lint_options.source_locations.insert(index + 1, location.source_key());
    }
    let mut report = analyze_text_with_options(&lines.join("\n"), &lint_options)?;
    for diagnostic in report.blocking.iter_mut().chain(report.advisory.iter_mut()) {
        diagnostic.fix = None;
        diagnostic.location = diagnostic.line.checked_sub(1)
            .and_then(|index| locations.get(index))
            .cloned();
    }
    report.limitations.extend([
        "PPTXのスライド本文と発表者ノートの表示文字だけを検査した".to_string(),
        "画像内文字、SmartArt変換前文字、暗号化内容は未検査である".to_string(),
    ]);
    Ok(report)
}
