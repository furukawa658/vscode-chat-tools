use serde::{Deserialize, Serialize};
use std::alloc::{Layout, alloc, dealloc, handle_alloc_error};
use std::slice;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(
    tag = "type",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum Block {
    FrontMatter {
        text: String,
        #[serde(default)]
        start_line: usize,
        #[serde(default)]
        end_line: usize,
    },
    Heading {
        level: u8,
        text: String,
        #[serde(default)]
        start_line: usize,
        #[serde(default)]
        end_line: usize,
    },
    Paragraph {
        text: String,
        #[serde(default)]
        start_line: usize,
        #[serde(default)]
        end_line: usize,
    },
    BulletList {
        items: Vec<String>,
        #[serde(default)]
        start_line: usize,
        #[serde(default)]
        end_line: usize,
    },
    NumberedList {
        items: Vec<String>,
        #[serde(default)]
        start_line: usize,
        #[serde(default)]
        end_line: usize,
    },
    Quote {
        text: String,
        #[serde(default)]
        start_line: usize,
        #[serde(default)]
        end_line: usize,
    },
    Code {
        language: String,
        text: String,
        #[serde(default)]
        start_line: usize,
        #[serde(default)]
        end_line: usize,
    },
    Table {
        alignments: Vec<String>,
        rows: Vec<Vec<String>>,
        #[serde(default)]
        start_line: usize,
        #[serde(default)]
        end_line: usize,
    },
    Rule {
        #[serde(default)]
        start_line: usize,
        #[serde(default)]
        end_line: usize,
    },
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum SessionDiffStatus {
    Modified,
    Added,
    Moved,
    Normalized,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionBlockDiff {
    pub block_index: usize,
    pub status: SessionDiffStatus,
    pub start_line: usize,
    pub end_line: usize,
    pub before_markdown: String,
    pub after_markdown: String,
    pub baseline_block_index: Option<usize>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct SessionDiffRequest {
    baseline_markdown: String,
    current_markdown: String,
}

pub fn parse_markdown(markdown: &str) -> Vec<Block> {
    let lines: Vec<&str> = markdown.lines().collect();
    let mut blocks = Vec::new();
    let mut index = 0;

    if lines.first().is_some_and(|line| line.trim() == "---") {
        if let Some(closing) = lines
            .iter()
            .enumerate()
            .skip(1)
            .find(|(_, line)| line.trim() == "---")
            .map(|(index, _)| index)
        {
            blocks.push(Block::FrontMatter {
                text: lines[1..closing].join("\n"),
                start_line: 0,
                end_line: closing,
            });
            index = closing + 1;
        }
    }

    while index < lines.len() {
        if lines[index].trim().is_empty() {
            index += 1;
            continue;
        }

        let line = lines[index].trim_end();
        let start_line = index;
        if line.trim_start().starts_with("```") || line.trim_start().starts_with("~~~") {
            let marker = line.trim_start();
            let fence = if marker.starts_with("```") {
                "```"
            } else {
                "~~~"
            };
            let language = marker[fence.len()..].trim().to_string();
            index += 1;
            let mut body = Vec::new();
            while index < lines.len() && !lines[index].trim_start().starts_with(fence) {
                body.push(lines[index]);
                index += 1;
            }
            if index < lines.len() {
                index += 1;
            }
            blocks.push(Block::Code {
                language,
                text: body.join("\n"),
                start_line,
                end_line: index.saturating_sub(1),
            });
            continue;
        }

        if let Some((level, text)) = parse_heading(line) {
            blocks.push(Block::Heading {
                level,
                text: text.to_string(),
                start_line,
                end_line: start_line,
            });
            index += 1;
            continue;
        }

        if is_rule(line) {
            blocks.push(Block::Rule {
                start_line,
                end_line: start_line,
            });
            index += 1;
            continue;
        }

        if index + 1 < lines.len() && is_table_delimiter(lines[index + 1]) && line.contains('|') {
            let rows = vec![split_table_row(line), split_table_row(lines[index + 1])];
            let alignments = rows[1].iter().map(|cell| parse_alignment(cell)).collect();
            let mut table_rows = vec![rows[0].clone()];
            index += 2;
            while index < lines.len()
                && !lines[index].trim().is_empty()
                && lines[index].contains('|')
            {
                table_rows.push(split_table_row(lines[index]));
                index += 1;
            }
            blocks.push(Block::Table {
                alignments,
                rows: table_rows,
                start_line,
                end_line: index.saturating_sub(1),
            });
            continue;
        }

        if line.trim_start().starts_with("- ")
            || line.trim_start().starts_with("* ")
            || line.trim_start().starts_with("+ ")
        {
            let mut items = Vec::new();
            while index < lines.len() {
                let current = lines[index].trim_start();
                if current.len() < 2
                    || !["- ", "* ", "+ "]
                        .iter()
                        .any(|prefix| current.starts_with(prefix))
                {
                    break;
                }
                items.push(current[2..].to_string());
                index += 1;
            }
            blocks.push(Block::BulletList {
                items,
                start_line,
                end_line: index.saturating_sub(1),
            });
            continue;
        }

        if let Some(item) = parse_numbered_item(line) {
            let mut items = vec![item.to_string()];
            index += 1;
            while index < lines.len() {
                if let Some(next) = parse_numbered_item(lines[index]) {
                    items.push(next.to_string());
                    index += 1;
                } else {
                    break;
                }
            }
            blocks.push(Block::NumberedList {
                items,
                start_line,
                end_line: index.saturating_sub(1),
            });
            continue;
        }

        if line.trim_start().starts_with("> ") {
            let mut quote = Vec::new();
            while index < lines.len() {
                let current = lines[index].trim_start();
                if !current.starts_with("> ") {
                    break;
                }
                quote.push(current[2..].to_string());
                index += 1;
            }
            blocks.push(Block::Quote {
                text: quote.join("\n"),
                start_line,
                end_line: index.saturating_sub(1),
            });
            continue;
        }

        let mut paragraph = vec![line.trim().to_string()];
        index += 1;
        while index < lines.len() && starts_paragraph(lines[index]) {
            paragraph.push(lines[index].trim().to_string());
            index += 1;
        }
        blocks.push(Block::Paragraph {
            text: paragraph.join("\n"),
            start_line,
            end_line: index.saturating_sub(1),
        });
    }

    blocks
}

pub fn serialize_markdown(blocks: &[Block]) -> String {
    let mut output = Vec::new();
    for block in blocks {
        let rendered = match block {
            Block::FrontMatter { text, .. } => format!("---\n{text}\n---"),
            Block::Heading { level, text, .. } => {
                format!("{} {}", "#".repeat((*level).clamp(1, 6) as usize), text)
            }
            Block::Paragraph { text, .. } => text.clone(),
            Block::BulletList { items, .. } => items
                .iter()
                .map(|item| format!("- {item}"))
                .collect::<Vec<_>>()
                .join("\n"),
            Block::NumberedList { items, .. } => items
                .iter()
                .enumerate()
                .map(|(index, item)| format!("{}. {item}", index + 1))
                .collect::<Vec<_>>()
                .join("\n"),
            Block::Quote { text, .. } => text
                .lines()
                .map(|line| format!("> {line}"))
                .collect::<Vec<_>>()
                .join("\n"),
            Block::Code { language, text, .. } => format!("```{}\n{}\n```", language, text),
            Block::Table {
                alignments, rows, ..
            } => serialize_table(alignments, rows),
            Block::Rule { .. } => "---".to_string(),
        };
        output.push(rendered);
    }
    output.join("\n\n") + if output.is_empty() { "" } else { "\n" }
}

fn block_lines(block: &Block) -> (usize, usize) {
    match block {
        Block::FrontMatter { start_line, end_line, .. }
        | Block::Heading { start_line, end_line, .. }
        | Block::Paragraph { start_line, end_line, .. }
        | Block::BulletList { start_line, end_line, .. }
        | Block::NumberedList { start_line, end_line, .. }
        | Block::Quote { start_line, end_line, .. }
        | Block::Code { start_line, end_line, .. }
        | Block::Table { start_line, end_line, .. }
        | Block::Rule { start_line, end_line } => (*start_line, *end_line),
    }
}

fn raw_block(markdown: &str, block: &Block) -> String {
    let lines: Vec<&str> = markdown.lines().collect();
    let (start_line, end_line) = block_lines(block);
    lines
        .get(start_line..=end_line.min(lines.len().saturating_sub(1)))
        .unwrap_or_default()
        .join("\n")
}

fn canonical_block(block: &Block) -> String {
    serialize_markdown(std::slice::from_ref(block)).trim_end_matches('\n').to_string()
}

pub fn compute_session_diffs(baseline_markdown: &str, current_markdown: &str) -> Vec<SessionBlockDiff> {
    if baseline_markdown == current_markdown {
        return Vec::new();
    }

    let baseline_blocks = parse_markdown(baseline_markdown);
    let current_blocks = parse_markdown(current_markdown);
    let baseline_raw: Vec<String> = baseline_blocks
        .iter()
        .map(|block| raw_block(baseline_markdown, block))
        .collect();
    let current_raw: Vec<String> = current_blocks
        .iter()
        .map(|block| raw_block(current_markdown, block))
        .collect();
    let baseline_canonical: Vec<String> = baseline_blocks.iter().map(canonical_block).collect();
    let current_canonical: Vec<String> = current_blocks.iter().map(canonical_block).collect();
    let min_len = baseline_blocks.len().min(current_blocks.len());
    let mut prefix_len = 0;
    while prefix_len < min_len && baseline_raw[prefix_len] == current_raw[prefix_len] {
        prefix_len += 1;
    }
    if prefix_len == baseline_blocks.len() && prefix_len == current_blocks.len() {
        return Vec::new();
    }

    let mut suffix_len = 0;
    while suffix_len < min_len.saturating_sub(prefix_len)
        && baseline_raw[baseline_blocks.len() - 1 - suffix_len]
            == current_raw[current_blocks.len() - 1 - suffix_len]
    {
        suffix_len += 1;
    }
    let baseline_mid_end = baseline_blocks.len() - suffix_len;
    let current_mid_end = current_blocks.len() - suffix_len;
    let baseline_mid_len = baseline_mid_end - prefix_len;
    let current_mid_len = current_mid_end - prefix_len;

    if baseline_mid_len.saturating_mul(current_mid_len) > 4_000_000 {
        return current_blocks[prefix_len..current_mid_end]
            .iter()
            .enumerate()
            .filter_map(|(offset, block)| {
                let current_index = prefix_len + offset;
                let baseline_index = prefix_len + offset;
                let before = baseline_raw.get(baseline_index);
                let after = &current_raw[current_index];
                if before.is_some_and(|value| value == after) {
                    return None;
                }
                let normalized = baseline_canonical
                    .get(baseline_index)
                    .is_some_and(|value| value == &current_canonical[current_index]);
                let (start_line, end_line) = block_lines(block);
                Some(SessionBlockDiff {
                    block_index: current_index,
                    status: if before.is_none() {
                        SessionDiffStatus::Added
                    } else if normalized {
                        SessionDiffStatus::Normalized
                    } else {
                        SessionDiffStatus::Modified
                    },
                    start_line,
                    end_line: end_line + 1,
                    before_markdown: before.cloned().unwrap_or_default(),
                    after_markdown: after.clone(),
                    baseline_block_index: (baseline_index < baseline_blocks.len()).then_some(baseline_index),
                })
            })
            .collect();
    }

    let table_stride = current_mid_len + 1;
    let mut table = vec![0_u32; (baseline_mid_len + 1) * table_stride];

    for baseline_offset in (0..baseline_mid_len).rev() {
        for current_offset in (0..current_mid_len).rev() {
            let cell = baseline_offset * table_stride + current_offset;
            table[cell] = if baseline_canonical[prefix_len + baseline_offset]
                == current_canonical[prefix_len + current_offset]
            {
                table[(baseline_offset + 1) * table_stride + current_offset + 1] + 1
            } else {
                table[(baseline_offset + 1) * table_stride + current_offset]
                    .max(table[cell + 1])
            };
        }
    }

    let mut anchors = Vec::new();
    let (mut baseline_offset, mut current_offset) = (0, 0);
    while baseline_offset < baseline_mid_len && current_offset < current_mid_len {
        if baseline_canonical[prefix_len + baseline_offset]
            == current_canonical[prefix_len + current_offset]
        {
            anchors.push((prefix_len + baseline_offset, prefix_len + current_offset));
            baseline_offset += 1;
            current_offset += 1;
        } else if table[(baseline_offset + 1) * table_stride + current_offset]
            >= table[baseline_offset * table_stride + current_offset + 1]
        {
            baseline_offset += 1;
        } else {
            current_offset += 1;
        }
    }

    let mut diffs = Vec::new();
    let mut baseline_cursor = prefix_len;
    let mut current_cursor = prefix_len;
    anchors.push((baseline_mid_end, current_mid_end));
    for (next_baseline, next_current) in anchors {
        let baseline_gap_len = next_baseline - baseline_cursor;
        let current_gap_len = next_current - current_cursor;
        let paired_len = baseline_gap_len.min(current_gap_len);

        for offset in 0..paired_len {
            let baseline_match = baseline_cursor + offset;
            let current_match = current_cursor + offset;
            let (start_line, end_line) = block_lines(&current_blocks[current_match]);
            diffs.push(SessionBlockDiff {
                block_index: current_match,
                status: SessionDiffStatus::Modified,
                start_line,
                end_line: end_line + 1,
                before_markdown: baseline_raw[baseline_match].clone(),
                after_markdown: current_raw[current_match].clone(),
                baseline_block_index: Some(baseline_match),
            });
        }

        for current_match in current_cursor + paired_len..next_current {
            let moved_from = baseline_canonical
                .iter()
                .position(|canonical| canonical == &current_canonical[current_match]);
            let (start_line, end_line) = block_lines(&current_blocks[current_match]);
            diffs.push(SessionBlockDiff {
                block_index: current_match,
                status: if moved_from.is_some() {
                    SessionDiffStatus::Moved
                } else {
                    SessionDiffStatus::Added
                },
                start_line,
                end_line: end_line + 1,
                before_markdown: moved_from.map_or_else(String::new, |index| baseline_raw[index].clone()),
                after_markdown: current_raw[current_match].clone(),
                baseline_block_index: moved_from,
            });
        }

        if next_baseline < baseline_blocks.len() && next_current < current_blocks.len()
            && baseline_raw[next_baseline] != current_raw[next_current]
        {
            let (start_line, end_line) = block_lines(&current_blocks[next_current]);
            diffs.push(SessionBlockDiff {
                block_index: next_current,
                status: SessionDiffStatus::Normalized,
                start_line,
                end_line: end_line + 1,
                before_markdown: baseline_raw[next_baseline].clone(),
                after_markdown: current_raw[next_current].clone(),
                baseline_block_index: Some(next_baseline),
            });
        }

        baseline_cursor = next_baseline.saturating_add(1);
        current_cursor = next_current.saturating_add(1);
    }

    diffs.sort_by_key(|diff| diff.block_index);
    diffs
}

fn parse_heading(line: &str) -> Option<(u8, &str)> {
    let line = line.trim_start();
    let count = line.bytes().take_while(|byte| *byte == b'#').count();
    if (1..=6).contains(&count) && line.as_bytes().get(count) == Some(&b' ') {
        Some((count as u8, line[count + 1..].trim()))
    } else {
        None
    }
}

fn is_rule(line: &str) -> bool {
    let compact: String = line
        .chars()
        .filter(|character| !character.is_whitespace())
        .collect();
    compact.len() >= 3
        && [('-',), ('*',), ('_',)]
            .iter()
            .any(|(character,)| compact.chars().all(|value| value == *character))
}

fn starts_paragraph(line: &str) -> bool {
    if line.trim().is_empty() {
        return false;
    }
    let line = line.trim_start();
    parse_heading(line).is_none()
        && !is_rule(line)
        && !line.starts_with("```")
        && !line.starts_with("~~~")
        && !line.starts_with("- ")
        && !line.starts_with("* ")
        && !line.starts_with("+ ")
        && !line.starts_with("> ")
        && parse_numbered_item(line).is_none()
}

fn parse_numbered_item(line: &str) -> Option<&str> {
    let line = line.trim_start();
    let marker_end = line.find(". ")?;
    line[..marker_end]
        .chars()
        .all(|character| character.is_ascii_digit())
        .then_some(&line[marker_end + 2..])
}

fn split_table_row(line: &str) -> Vec<String> {
    let trimmed = line.trim().trim_start_matches('|').trim_end_matches('|');
    let mut cells = Vec::new();
    let mut current = String::new();
    let mut escaped = false;
    for character in trimmed.chars() {
        if escaped && character == '|' {
            current.push('|');
            escaped = false;
        } else if character == '\\' {
            escaped = true;
        } else if character == '|' {
            cells.push(current.trim().to_string());
            current.clear();
            escaped = false;
        } else {
            if escaped {
                current.push('\\');
            }
            current.push(character);
            escaped = false;
        }
    }
    if escaped {
        current.push('\\');
    }
    cells.push(current.trim().to_string());
    cells
}

fn is_table_delimiter(line: &str) -> bool {
    let cells = split_table_row(line);
    !cells.is_empty()
        && cells.iter().all(|cell| {
            let value = cell.trim_matches(':').trim();
            value.len() >= 3 && value.chars().all(|character| character == '-')
        })
}

fn parse_alignment(cell: &str) -> String {
    let value = cell.trim();
    match (value.starts_with(':'), value.ends_with(':')) {
        (true, true) => "center".to_string(),
        (true, false) => "left".to_string(),
        (false, true) => "right".to_string(),
        _ => "none".to_string(),
    }
}

fn serialize_table(alignments: &[String], rows: &[Vec<String>]) -> String {
    let column_count = rows.first().map_or(alignments.len(), Vec::len);
    if column_count == 0 {
        return String::new();
    }
    let header = rows
        .first()
        .cloned()
        .unwrap_or_else(|| vec![String::new(); column_count]);
    let delimiter: Vec<String> = (0..column_count)
        .map(|index| match alignments.get(index).map(String::as_str) {
            Some("left") => ":---".to_string(),
            Some("center") => ":---:".to_string(),
            Some("right") => "---:".to_string(),
            _ => "---".to_string(),
        })
        .collect();
    let mut lines = vec![
        serialize_table_row(&header),
        serialize_table_row(&delimiter),
    ];
    for row in rows.iter().skip(1) {
        lines.push(serialize_table_row(row));
    }
    lines.join("\n")
}

fn serialize_table_row(cells: &[String]) -> String {
    format!(
        "| {} |",
        cells
            .iter()
            .map(|cell| cell.replace('|', "\\|"))
            .collect::<Vec<_>>()
            .join(" | ")
    )
}

unsafe fn read_bytes<'a>(pointer: *const u8, length: usize) -> &'a [u8] {
    unsafe { slice::from_raw_parts(pointer, length) }
}

fn allocation_layout(length: usize) -> Layout {
    Layout::from_size_align(length.max(1), 1).expect("Fastmd allocation layout is valid")
}

fn return_bytes(mut bytes: Vec<u8>) -> u64 {
    let length = bytes.len();
    let pointer = fastmd_alloc(length);
    if length > 0 {
        unsafe { std::ptr::copy_nonoverlapping(bytes.as_ptr(), pointer, length) };
    }
    bytes.clear();
    ((pointer as usize as u64) << 32) | length as u64
}

#[unsafe(no_mangle)]
pub extern "C" fn fastmd_alloc(length: usize) -> *mut u8 {
    let pointer = unsafe { alloc(allocation_layout(length)) };
    if pointer.is_null() {
        handle_alloc_error(allocation_layout(length));
    }
    pointer
}

#[unsafe(no_mangle)]
pub unsafe extern "C" fn fastmd_free(pointer: *mut u8, length: usize) {
    if !pointer.is_null() {
        unsafe { dealloc(pointer, allocation_layout(length)) };
    }
}

#[unsafe(no_mangle)]
pub unsafe extern "C" fn fastmd_markdown_to_json(pointer: *const u8, length: usize) -> u64 {
    let text = String::from_utf8_lossy(unsafe { read_bytes(pointer, length) });
    let bytes = serde_json::to_vec(&parse_markdown(&text)).unwrap_or_else(|_| b"[]".to_vec());
    return_bytes(bytes)
}

#[unsafe(no_mangle)]
pub unsafe extern "C" fn fastmd_json_to_markdown(pointer: *const u8, length: usize) -> u64 {
    let bytes = unsafe { read_bytes(pointer, length) };
    let markdown = serde_json::from_slice::<Vec<Block>>(bytes)
        .map(|blocks| serialize_markdown(&blocks))
        .unwrap_or_else(|error| format!("<!-- Fastmd serialization error: {error} -->\n"));
    return_bytes(markdown.into_bytes())
}

#[unsafe(no_mangle)]
pub unsafe extern "C" fn fastmd_session_diffs(pointer: *const u8, length: usize) -> u64 {
    let bytes = unsafe { read_bytes(pointer, length) };
    let diffs = serde_json::from_slice::<SessionDiffRequest>(bytes)
        .map(|request| compute_session_diffs(&request.baseline_markdown, &request.current_markdown))
        .unwrap_or_default();
    return_bytes(serde_json::to_vec(&diffs).unwrap_or_else(|_| b"[]".to_vec()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn round_trips_supported_blocks() {
        let source = "# Fastmd\n\nText with **bold**.\n\n- one\n- two\n\n1. first\n2. second\n\n```ts\nconst value = 1;\n```\n\n| Name | Value |\n| :--- | ---: |\n| Alpha | 1 |\n\n---\n";
        let blocks = parse_markdown(source);
        assert_eq!(blocks.len(), 7);
        let rendered = serialize_markdown(&blocks);
        let reparsed = parse_markdown(&rendered);
        assert_eq!(reparsed, blocks);
    }

    #[test]
    fn preserves_yaml_front_matter() {
        let source = "---\ntitle: Fastmd\ntags: [markdown, rust]\n---\n\n# Fastmd\n";
        let blocks = parse_markdown(source);
        assert_eq!(
            blocks.first(),
            Some(&Block::FrontMatter {
                text: "title: Fastmd\ntags: [markdown, rust]".into(),
                start_line: 0,
                end_line: 3,
            })
        );
        assert_eq!(parse_markdown(&serialize_markdown(&blocks)), blocks);
    }

    #[test]
    fn accepts_wasm_style_table_without_surrounding_pipes() {
        let blocks = parse_markdown("A | B\n--- | :---:\n1 | 2\n");
        assert_eq!(
            blocks,
            vec![Block::Table {
                alignments: vec!["none".into(), "center".into()],
                rows: vec![vec!["A".into(), "B".into()], vec!["1".into(), "2".into()]],
                start_line: 0,
                end_line: 2,
            }]
        );
    }

    #[test]
    fn distinguishes_normalized_blocks_from_modified_blocks() {
        let baseline = "# Title\n\n* Item 1\n* Item 2\n\nOriginal paragraph.\n";
        let current = "# Title\n\n- Item 1\n- Item 2\n\nEdited paragraph.\n";
        let diffs = compute_session_diffs(baseline, current);

        assert_eq!(diffs.len(), 2);
        assert_eq!(diffs[0].status, SessionDiffStatus::Normalized);
        assert_eq!(diffs[0].block_index, 1);
        assert_eq!(diffs[0].before_markdown, "* Item 1\n* Item 2");
        assert_eq!(diffs[1].status, SessionDiffStatus::Modified);
        assert_eq!(diffs[1].block_index, 2);
        assert_eq!(diffs[1].start_line, 5);
        assert_eq!(diffs[1].end_line, 6);
    }

    #[test]
    fn classifies_added_and_moved_blocks() {
        let baseline = "First.\n\nSecond.\n\nThird.\n";
        let current = "Second.\n\nFirst.\n\nAdded.\n\nThird.\n";
        let diffs = compute_session_diffs(baseline, current);

        assert!(diffs.contains(&SessionBlockDiff {
            block_index: 1,
            status: SessionDiffStatus::Moved,
            start_line: 2,
            end_line: 3,
            before_markdown: "First.".into(),
            after_markdown: "First.".into(),
            baseline_block_index: Some(0),
        }));
        assert!(diffs.iter().any(|diff| {
            diff.block_index == 2 && diff.status == SessionDiffStatus::Added
        }));
    }

    #[test]
    fn bounds_lcs_memory_for_large_documents() {
        let baseline = (0..2_100)
            .map(|index| format!("Block {index}."))
            .collect::<Vec<_>>()
            .join("\n\n");
        let current = baseline.replacen("Block 100.", "Changed block.", 1);
        let diffs = compute_session_diffs(&baseline, &current);

        assert_eq!(diffs.len(), 1);
        assert_eq!(diffs[0].block_index, 100);
        assert_eq!(diffs[0].status, SessionDiffStatus::Modified);
    }
}
