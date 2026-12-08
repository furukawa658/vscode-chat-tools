use crate::gate::GateFinding;

pub fn autofix(source: &str) -> (String, usize) {
    let mut result = String::new();
    let mut fixed = 0;
    let mut in_fence = false;
    for (index, line) in source.split_inclusive(['\n', '\r']).enumerate() {
        let has_newline = line.ends_with('\n') || line.ends_with('\r');
        let mut raw = line.trim_end_matches(['\n', '\r']).to_string();
        if raw.trim_start().starts_with("```") || raw.trim_start().starts_with("~~~") {
            in_fence = !in_fence;
        } else if !in_fence {
            let mut rest = raw.as_str();
            let mut fixed_line = String::new();
            let mut in_inline_code;
            while let Some(open) = rest.find("**(") {
                fixed_line.push_str(&rest[..open]);
                in_inline_code = fixed_line.matches('`').count() % 2 == 1;
                if in_inline_code {
                    fixed_line.push_str("**(");
                    rest = &rest[open + 3..];
                    continue;
                }
                let after_open = &rest[open + 3..];
                if let Some(close) = after_open.find(")**") {
                    let inner = &after_open[..close];
                    if inner.contains('`') {
                        fixed_line.push_str("**(");
                        fixed_line.push_str(inner);
                        fixed_line.push_str(")**");
                    } else {
                        fixed_line.push_str("(**");
                        fixed_line.push_str(inner);
                        fixed_line.push_str("**)");
                        fixed += 1;
                    }
                    rest = &after_open[close + 3..];
                } else {
                    fixed_line.push_str(rest);
                    rest = "";
                }
            }
            fixed_line.push_str(rest);
            raw = fixed_line;
        }
        result.push_str(&raw);
        if has_newline && index + 1 < source.lines().count().max(1) { result.push('\n'); }
    }
    (result, fixed)
}

pub fn findings(text: &str) -> Vec<GateFinding> {
    let mut result = Vec::new();
    let mut in_fence = false;
    for (index, raw) in text.lines().enumerate() {
        let line = index + 1;
        let trimmed = raw.trim();
        if trimmed.starts_with("```") || trimmed.starts_with("~~~") { in_fence = !in_fence; continue; }
        if in_fence || trimmed.is_empty() || trimmed.starts_with("<!--") { continue; }
        let invalid_bracket = raw.contains("**「") || raw.contains("**『") || raw.contains("「**") || raw.contains("』**") || raw.contains("**(") || raw.contains(")**") || raw.contains("。**") || raw.contains("、**");
        let opens = raw.matches("**").count();
        if invalid_bracket || opens % 2 == 1 {
            result.push(GateFinding {
                rule_id: "bold_not_rendered".to_string(),
                code: "E1".to_string(),
                severity: "warning".to_string(),
                line,
                column: raw.find("**").map(|value| value + 1).unwrap_or(1),
                length: 2,
                message: "太字の記号が隣接記号のため表示されない可能性があります。".to_string(),
                suggestion: "かっこ・句読点の内側だけを太字にするか、半角スペースを調整してください。".to_string(),
                excerpt: raw.trim().chars().take(60).collect(),
                fix: None,
                do_not_fix_when: "Markdownとして表示されない文書（プレーンテキスト、Word）".to_string(),
            });
        }
    }
    result
}
