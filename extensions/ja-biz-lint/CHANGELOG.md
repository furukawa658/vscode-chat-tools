# Changelog

## 0.6.2

- Improve Marketplace discovery with Japanese readability, proofreading, business-writing, and Markdown lint search terms.
- Add review, issue, and repository feedback links to the Marketplace README.

## 0.6.1

- Fixed the Marketplace version and install badges to use the active VS Marketplace badge endpoint.
- Synchronized release metadata across the package manifest and Rust MCP server.

## 0.6.0

- Added `minutes`, `guide`, `manual`, `memo`, and `email` document profiles without limiting JA Biz Lint to slide content.
- Added advisory reading-load checks for double negation, long kanji runs, and buried lists while keeping pass/reject behavior unchanged.
- Added `baseline_report` and `baseline_path` recheck inputs with `resolved`, `new`, and `persisting` finding differences.
- Updated MCP guidance, Marketplace metadata, English and Japanese README files, and release-version checks.

## 0.5.0

- Added slide-oriented Japanese vocabulary presets and safe PPTX slide/note text extraction with source locations.
- Added structured source allowances, protected rewrite values, and storyline validation for evidence, calculations, unconfirmed items, decisions, and PPTX text tracing.
- Added cross-document comparison for terminology, numeric units, dates, state labels, references, and missing values across Markdown, YAML, and PPTX.
- Added proposal, plan, approval, report, and presentation profiles while preserving business, technical, and casual compatibility.
- Added a shared slide-run contract for JA Biz Lint content, SLIDEX-RAY layout/visual, and human-pending gates.
- Updated English and Japanese Marketplace guidance for the complete slide-document workflow.

## 0.4.0

- Added checks for empty filler phrases, abstract metaphor verbs, translated "open question" wording, and continued assertions without an evidence marker.
- Unified lint options across `lint_japanese` and `write_japanese_document`.
- Added English and Japanese Marketplace guidance for the three AI-writing symptom classes.

## 0.3.0

- Rebuilt the extension as an MCP-only quality gate for AI agents. The editor diagnostics, Quick Fix, status bar, commands, and settings were removed.
- Replaced the Node.js MCP server with a Rust MCP server (rmcp) in the bundled binary.
- Redefined results as `pass` or `reject` with `blocking` and `advisory` findings. `score` is now a reference value per 1,000 characters.
- Integrated the gate rules: AI-style patterns, banned and big-word vocabulary, allow terms with reasons, original-line exemption, and bold markup autofix.
- Added `write_japanese_document` (save gate with root, extension, overwrite, and log controls) and `verify_rewrite` (meaning-preservation check).

## 0.2.0

- Added BIZ-07 through BIZ-11 for honorifics, hedging, katakana density, punctuation, and orthographic variants.
- Added business, technical, and casual document profiles plus inline suppression directives.
- Added deterministic UTF-16 Quick Fixes, document-wide Fix All, target-score status, rule exclusions, and custom dictionary settings.
- Extended the MCP tool with profile, disabled-rule, custom-dictionary, and auto-fixable diagnostic fields.
- Updated Marketplace metadata, English and Japanese README files, and the extension icon.

## 0.1.1

- Fixed Marketplace README links to the extension-specific English, Japanese, and changelog files.

## 0.1.0

- Added local Japanese business-document readability diagnostics.
- Added VS Code diagnostics, status-bar score, and manual analysis command.
- Added the `lint_business_japanese` MCP tool for agent self-repair.
- Added BIZ-01 through BIZ-06 and Yule's K metrics.
