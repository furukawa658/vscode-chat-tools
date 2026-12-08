[![Marketplace](https://img.shields.io/visual-studio-marketplace/v/ShunsukeF.ja-biz-lint)](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.ja-biz-lint)
[![Repository](https://img.shields.io/badge/GitHub-repository-181717?logo=github)](https://github.com/furukawa658/vscode-chat-tools/tree/main/extensions/ja-biz-lint)
[![License](https://img.shields.io/badge/license-MIT-blue.svg)](https://github.com/furukawa658/vscode-chat-tools/blob/main/LICENSE)

![JA Biz Lint - Business Japanese Readability feature overview](https://raw.githubusercontent.com/furukawa658/vscode-chat-tools/main/extensions/ja-biz-lint/media/readme/ja-biz-lint-demo.gif)

JA Biz Lint surfaces long sentences, passive voice, repetition, and abstract wording locally.

# JA Biz Lint - Business Japanese Readability

For people and AI agents writing Japanese business documents in VS Code. JA Biz Lint detects concrete readability risks, applies deterministic Quick Fixes, and returns repair targets through an MCP tool.

It analyzes Markdown and plain-text documents locally with a bundled Rust binary and Lindera's embedded dictionary. Document text is not sent to an external LLM for analysis.

Japanese: [README.ja.md](https://github.com/furukawa658/vscode-chat-tools/blob/main/extensions/ja-biz-lint/README.ja.md)

## Rules

| Rule | What it checks | Quick Fix |
| --- | --- | :---: |
| BIZ-01 | Very long or unusually uniform sentences | No |
| BIZ-02 | Repeated `の` chains and formal nouns | No |
| BIZ-03 | Repeated sentence endings and low ending variety | No |
| BIZ-04 | Large distance from subject marker to predicate | No |
| BIZ-05 | Abstract Sino-Japanese vocabulary, long kanji runs, and repeated vocabulary | No |
| BIZ-06 | Concentrated passive voice | No |
| BIZ-07 | Double honorifics and repeated `させていただく` | Yes |
| BIZ-08 | Concentrated hedging and ambiguous phrases | No |
| BIZ-09 | Dense katakana business jargon | No |
| BIZ-10 | Excessive commas and repeated topic marker `は` | No |
| BIZ-11 | Orthographic variants and full-width alphanumerics | Yes |

JA Biz Lint is a readability aid. Its score does not determine authorship or prove linguistic correctness.

## Quick Start

1. Install the extension:

```bash
code --install-extension ShunsukeF.ja-biz-lint
```

2. Open a Japanese Markdown or plain-text document.
3. Review the score in the status bar and diagnostics in the Problems panel.
4. Press `Ctrl+.` (`Cmd+.`) on a supported diagnostic, or run `JA Biz Lint: Fix All Auto-Fixable Issues in Document`.

## Quick Fix and Suppression

Quick Fixes are deterministic and available for double honorifics, selected orthographic variants, and full-width alphanumerics. JA Biz Lint applies all-document edits from the end of the document so UTF-16 positions do not shift.

Use inline directives for quoted or approved wording:

```markdown
<!-- ja-biz-lint-disable-next-line BIZ-07 -->
おっしゃられる通りです。

<!-- ja-biz-lint-disable BIZ-09, BIZ-10 -->
This block skips katakana-density and punctuation checks.
<!-- ja-biz-lint-enable -->
```

## Document Profiles

- `business`: proposals, external emails, and reports
- `technical`: specifications and README documents
- `casual`: daily reports and draft chat messages

Profiles control sentence-length, katakana-density, and comma-count thresholds. Project terminology can be added to `ja-biz-lint.customDictionary`.

## AI Agent Workflow

The extension provides `lint_business_japanese` through its MCP server provider. The tool accepts `text` or an absolute UTF-8 `file_path`, plus optional `target_score`, `profile`, `disabled_rules`, and `custom_dictionary` values.

The response includes `naturalness_score`, `target_score`, `profile`, `status`, `needs_self_repair`, `auto_fixable_count`, `diagnostics`, and `agent_instruction`. Diagnostics with deterministic replacements include a UTF-16 `fix`. Agents should apply fixes, rewrite the remaining warnings, and call the tool again.

## Settings

| Setting | Default | Purpose |
| --- | --- | --- |
| `ja-biz-lint.enabled` | `true` | Enable or disable automatic analysis |
| `ja-biz-lint.debounceMs` | `400` | Delay analysis after an edit |
| `ja-biz-lint.profile` | `business` | Select document thresholds |
| `ja-biz-lint.targetScore` | `80` | Show progress against this score |
| `ja-biz-lint.disabledRules` | `[]` | Disable selected rule IDs |
| `ja-biz-lint.customDictionary` | `[]` | Exclude domain terms from density warnings |

## Requirements and Privacy

- VS Code `1.105.0` or later
- Japanese Markdown and plain-text files
- Windows x64, Linux x64/arm64, or macOS x64/arm64 platform package
- A trusted workspace is required because the extension executes its bundled native binary

The analyzer skips fenced code blocks, headings, tables, empty lines, and horizontal rules. Document text is passed to the bundled local process through standard input. The analyzer itself does not call an external LLM or upload document text. MCP file analysis reads the absolute path supplied by the client.

## Commands

- `JA Biz Lint: Analyze Current Document`
- `JA Biz Lint: Fix All Auto-Fixable Issues in Document`

## Limitations

- Japanese-only analysis
- Heuristic thresholds are guidance for business writing, not universal style rules
- Short documents may not contain enough evidence for stable statistical interpretation
- Suggested fixes should be reviewed before use in legal, contractual, or approved fixed wording

## Support

- [Report an issue](https://github.com/furukawa658/vscode-chat-tools/issues)
- [Source repository](https://github.com/furukawa658/vscode-chat-tools)
- [Changelog](https://github.com/furukawa658/vscode-chat-tools/blob/main/extensions/ja-biz-lint/CHANGELOG.md)

Licensed under [MIT](https://github.com/furukawa658/vscode-chat-tools/blob/main/LICENSE).
