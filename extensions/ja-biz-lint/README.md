[![Marketplace](https://vsmarketplacebadges.dev/version/ShunsukeF.ja-biz-lint.svg)](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.ja-biz-lint) [![Installs](https://vsmarketplacebadges.dev/installs/ShunsukeF.ja-biz-lint.svg)](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.ja-biz-lint)
[![Repository](https://img.shields.io/badge/GitHub-repository-181717?logo=github)](https://github.com/furukawa658/vscode-chat-tools/tree/main/extensions/ja-biz-lint)
[![License](https://img.shields.io/badge/license-MIT-blue.svg)](https://github.com/furukawa658/vscode-chat-tools/blob/main/LICENSE)

# JA Biz Lint - Business Japanese Readability

An MCP quality gate for AI agents that write Japanese business documents. JA Biz Lint returns `pass` or `reject`, lists blocking findings that must be fixed, refuses to save rejected documents, and checks that a rewrite keeps numbers, dates, IDs, negation, and conditions.

Analysis runs locally in a bundled Rust binary with Lindera's embedded dictionary. Document text is not sent to an external service.

Japanese: [README.ja.md](https://github.com/furukawa658/vscode-chat-tools/blob/main/extensions/ja-biz-lint/README.ja.md)

## New in 0.6.2

- Improve Marketplace discovery for Japanese proofreading, readability, business writing, and Markdown linting.
- Add direct review, issue, and repository feedback links.

## New in 0.6.1

- Uses the active VS Marketplace badge endpoint for version and install badges.
- Keeps package, changelog, and Rust MCP server release metadata aligned.

## New in 0.6.0

JA Biz Lint now supports the review loop for business documents beyond slides:

- **Document profiles**: `minutes`, `guide`, `manual`, `memo`, and `email` join the existing proposal, plan, approval, report, and presentation profiles.
- **Reading-load advisories**: double negation, long kanji runs, and lists buried in long sentences are returned without changing `pass` or `reject`.
- **Recheck differences**: pass the previous report as `baseline_report` or `baseline_path` to receive `resolved`, `new`, and `persisting` findings.
- **Existing slide workflow**: storyline, cross-document, PPTX text, and SLIDEX-RAY integration remain available.

## Quick Start

1. Install `ShunsukeF.ja-biz-lint` from VS Code Marketplace.
2. Trust the workspace and approve the `JA Biz Lint MCP` server for the agent.
3. Let the agent call `lint_japanese` with `text` or `file_path`, fix `blocking` findings, and call it again until `status` is `pass`.

Use `write_japanese_document` when the agent should save only a passing `.md` or `.txt` file.

## MCP Tools

The extension registers the `JA Biz Lint MCP` server. It has no editor UI, commands, or settings since 0.3.0.

| Tool | Purpose |
| --- | --- |
| `lint_japanese` | Check `text`, a Markdown/Text `file_path`, or a PPTX `file_path`. Returns `status`, `blocking`, `advisory`, `score`, and `summary`. PPTX findings include the slide number, slide or notes container, and paragraph position. |
| `write_japanese_document` | Fix bold markup without changing words, check the text, and save it only when the status is `pass`. |
| `verify_rewrite` | Compare `original` and `rewritten` and reject meaning-relevant differences. Notation-only differences are ignored. |
| `lint_storyline` | Validate storyline YAML for required sections, evidence, calculations, unconfirmed decisions, role/schedule/risk/alternative detail, and optional design JSON or PPTX lead tracing. |
| `lint_corpus` | Compare two or more Markdown, YAML, and PPTX files for terminology, numeric, date, state, and reference inconsistencies. |
| `validate_slide_run` | Normalize JA Biz Lint and SLIDEX-RAY reports into content, layout, visual, and human-pending gates. |

`lint_japanese` and `write_japanese_document` accept `profile`, `disabled_rules`, `custom_dictionary`, `vocabulary_path`, and `vocabulary_preset`. Document profiles are `proposal`, `plan`, `approval`, `report`, `presentation`, `minutes`, `guide`, `manual`, `memo`, and `email`; legacy `business`, `technical`, and `casual` profiles remain available. Purpose profiles apply `PROFILE-STRUCTURE` and `PROFILE-EVIDENCE` according to document type, while `email` adjusts text thresholds without forcing a fixed template. The `presentation` profile checks text content only, not font size, coordinates, colors, or layout. Structured documents may extend `allow` beyond `term` and a non-empty `reason` with `path`, `original`, and `source_sha256`. JA Biz Lint applies the allowance only when all three values match the current file. They also accept `original` or `original_path` so lines kept from the source are not rejected.

For a recheck, pass exactly one of `baseline_report` (the previous JSON report) or `baseline_path` (an allowed UTF-8 JSON file). JA Biz Lint adds `diff.resolved`, `diff.new`, and `diff.persisting` without changing `status`, `blocking`, or `advisory`. `READ-01` double-negation candidates, `READ-02` long kanji runs, and `READ-03` buried-list candidates remain advisory; the agent must decide whether a change preserves meaning and improves reading load.

Set `vocabulary_preset: "slide-business-ja"` to lint slide-oriented banned terms and underspecified big words with an embedded vocabulary. `vocabulary_path` or `JA_BIZ_LINT_VOCABULARY` takes precedence over the preset. Duplicate matches for the same rule and line are emitted once.

For PPTX, only displayed slide text and speaker notes are read. Image text, pre-conversion SmartArt text, and encrypted content are reported as uninspected. Shape placement, overlap, clipping, and text fitting belong to SLIDEX-RAY and are not checked by JA Biz Lint.

`verify_rewrite` accepts `protected_values: [{ label, value }]`. If a protected owner, deadline, conclusion, certainty marker, or other value disappears or changes count, the tool rejects and returns the labeled difference in `protected_changes`.

`lint_storyline` accepts `text` or an absolute UTF-8 YAML `file_path`. It also accepts one of inline `design`, a `design_path`, or a `pptx_path`; placement checks trace each main claim to displayed text, require hypothesis or unconfirmed markers, and require calculation values and decision/review slides. PPTX geometry is still owned by SLIDEX-RAY.

`lint_corpus` accepts at least two absolute `paths` and optional `terms: [{ preferred, variants }]`. Explicit dictionary variants are reported as `confirmed`; differences in dates, amounts, units, state labels, milestones, page references, or business-day counts are reported as `candidate`. Findings separate `within-document` from `cross-file` relations and list missing documents. The tool does not decide which value or term is business-correct and does not rewrite files.

At the end of `/slide`, run `lint_storyline` and `lint_corpus` for content, run SLIDEX-RAY for `layout` and `visual`, and pass the shared `run_id`, artifact path and SHA-256, both `report_path` values, and human-pending items to `validate_slide_run`. Its `1.0` contract preserves each producer and report path and returns `content`, `layout`, `visual`, and `human_pending` gates. A stale hash, unsupported gate, rollback failure, or missing required report cannot produce `passed`. Overflow, overlap, and safe-margin repair stays within the SLIDEX-RAY allowlist; when structural intent is unclear, regenerate instead of letting JA Biz Lint edit geometry.

## Pass and Reject

- `blocking` findings set `status` to `reject`. They include AI-style patterns (empty filler phrases, translationese, abstract metaphors, count declarations, structure announcements, dashes, emoji, trailing colons, repeated vague endings, repeated antithesis, bold label lists), banned vocabulary, unconcrete big words, double honorifics (BIZ-07), and orthographic variants (BIZ-11).
- `advisory` findings do not change `status`. They include BIZ-01 to BIZ-06, BIZ-08 to BIZ-10, READ-01 to READ-03 reading-load signals, weaker style signals, and unsupported-assertion candidates that lack a stated scope or evidence marker.
- `score` is a reference value from 0 to 100 based on findings per 1,000 characters. Use `status`, not `score`, to decide.

## Save Gate Settings

| Environment variable | Purpose |
| --- | --- |
| `JA_BIZ_LINT_ROOTS` | Directories where `write_japanese_document` may write (OS path separator). Defaults to the current directory. Only `.md` and `.txt` are written. Existing files require `overwrite: true`. |
| `JA_BIZ_LINT_LOG` | Optional JSONL file that records each save. |
| `JA_BIZ_LINT_VOCABULARY` | Optional Markdown vocabulary table of big words and banned words. `vocabulary_path` overrides it per call. |

## Requirements

- VS Code `1.105.0` or later with MCP support
- Windows x64, Linux x64/arm64, or macOS x64/arm64 platform package
- A trusted workspace, because the extension runs its bundled native binary

## Limitations

- Japanese only
- Rules are heuristics for business writing, not universal style rules
- Review results before applying them to legal, contractual, or approved fixed wording

## Support

- [Report an issue](https://github.com/furukawa658/vscode-chat-tools/issues)
- [Changelog](https://github.com/furukawa658/vscode-chat-tools/blob/main/extensions/ja-biz-lint/CHANGELOG.md)
- [Third-party notices](https://github.com/furukawa658/vscode-chat-tools/blob/main/extensions/ja-biz-lint/THIRD_PARTY_NOTICES.md)

Licensed under [MIT](https://github.com/furukawa658/vscode-chat-tools/blob/main/LICENSE).

## Feedback and support

- [Rate or review this extension](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.ja-biz-lint&ssr=false#review-details)
- [Report a problem](https://github.com/furukawa658/vscode-chat-tools/issues)
- [Star the repository](https://github.com/furukawa658/vscode-chat-tools)
