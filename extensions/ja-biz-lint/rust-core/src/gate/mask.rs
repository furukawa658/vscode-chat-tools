#[derive(Debug, Clone)]
pub struct ScanLine {
    pub no: usize,
    pub raw: String,
    pub text: String,
    pub kind: String,
}

pub fn scan_lines(text: &str) -> Vec<ScanLine> {
    let lines = text.replace("\r\n", "\n").replace('\r', "\n");
    let mut result = Vec::new();
    let mut fence = false;
    let mut front_matter = false;
    let mut front_matter_closed = false;

    for (index, raw) in lines.split('\n').enumerate() {
        let stripped = raw.trim();
        if index == 0 && stripped == "---" { front_matter = true; continue; }
        if front_matter && !front_matter_closed {
            if stripped == "---" { front_matter_closed = true; }
            continue;
        }
        if stripped.starts_with("```") || stripped.starts_with("~~~") {
            fence = !fence;
            continue;
        }
        if fence || stripped.is_empty() || stripped.starts_with('>') || stripped.starts_with("![") {
            continue;
        }
        let kind = if stripped.starts_with('#') { "heading" }
            else if stripped.starts_with('|') { "table" }
            else if stripped.starts_with("- ") || stripped.starts_with("* ") || stripped.starts_with("+ ")
                || stripped.chars().next().is_some_and(|ch| ch.is_ascii_digit()) { "list" }
            else { "prose" };
        let mut text = raw.to_string();
        text = text.replace("**", "").replace("__", "");
        text = text.replace('`', "");
        let mut quote_result = String::new();
        let mut quote_open = false;
        for character in text.chars() {
            if character == '「' { quote_open = true; quote_result.push(character); }
            else if character == '」' { quote_open = false; quote_result.push(character); }
            else if quote_open { quote_result.push('〇'); }
            else { quote_result.push(character); }
        }
        text = quote_result;
        let text = text.split("<!--").next().unwrap_or(&text).trim().to_string();
        if text.is_empty() { continue; }
        result.push(ScanLine { no: index + 1, raw: raw.to_string(), text, kind: kind.to_string() });
    }
    result
}
