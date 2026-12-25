[![License: MIT](https://img.shields.io/badge/license-MIT-green)](https://github.com/furukawa658/vscode-chat-tools/blob/main/extensions/shitatame/LICENSE)

![CodeSpec Sync feature overview](https://raw.githubusercontent.com/furukawa658/vscode-chat-tools/main/extensions/shitatame/media/readme/shitatame-demo.gif)

CodeSpec Sync detects design drift, updates only affected specifications, and creates review evidence you can share in a pull request.

# CodeSpec Sync - Keep Design Docs in Sync

For VS Code developers and coding agents that maintain basic-design documents alongside C#, TypeScript, and SQL code. CodeSpec Sync reads source evidence, reports contract changes, updates the affected Markdown, and exports a PR-ready drift report.

[Install from the VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.shitatame) · [Report an issue](https://github.com/furukawa658/vscode-chat-tools/issues)

## Quick start

```text
ext install ShunsukeF.shitatame
```

1. Install the extension, approve any VS Code workspace prompt, and reload if requested.
2. Open a trusted workspace and run **CodeSpec Sync: Bootstrap Basic Design** from the Command Palette.
3. Save supported source files, review the reported drift, and run **CodeSpec Sync: Copy PR Design Drift Report** when the change is ready to share.

## Before and after

| Before | With CodeSpec Sync |
| --- | --- |
| Search source and design files manually for contract differences | Detect changed fields, rules, endpoints, and units from the source baseline |
| Regenerate a complete document set for one code change | Synchronize only the affected design unit |
| Rebuild review notes by hand | Copy a PR-ready Markdown table and detailed change list to the clipboard |

## Share review evidence

Run **CodeSpec Sync: Copy PR Design Drift Report** to rescan the workspace, copy the current drift summary, and paste it into a pull request. The report includes the change type, unit ID, source file, field and rule details, and a Marketplace link.

Coding agents can use the same formatter through the `render_design_drift_report` MCP tool. This gives agents structured input from the `check_design_drift` tool and a human-readable output for PR descriptions, review comments, and handoff notes.

## Core workflow

1. **Bootstrap once:** create `.shitatame/spec-ir.json` from supported source files.
2. **Detect on save:** inspect C# DTOs, TypeScript Zod schemas, and SQL DDL without rebuilding every document.
3. **Sync selectively:** use the status bar, Diagnostics, or CodeLens to update one detected unit.
4. **Share or export:** copy PR evidence, or run a full export when a complete delivery bundle is required.

## Supported source evidence

| Source | Extracted evidence |
| --- | --- |
| C# DTO, record, entity | Properties, positional records, types, required flags, DataAnnotations, XML summaries, cross-file FluentValidation |
| C# Minimal API | HTTP method, route, status codes, request and response type references |
| C# state changes | Guard-to-assignment transitions |
| TypeScript Zod | Fields, JSDoc logical names, types, optional flags, min/max, regex |
| TransactSQL DDL | Columns, types, lengths, and `NOT NULL` constraints |

## Commands

- **CodeSpec Sync: Bootstrap Basic Design**
- **CodeSpec Sync: Check Design Drift**
- **CodeSpec Sync: Sync Detected Design Drift**
- **CodeSpec Sync: Copy PR Design Drift Report**
- **CodeSpec Sync: Export Full Basic Design**
- **CodeSpec Sync: Open Design Sync Menu**

## MCP tools

| Tool | Result |
| --- | --- |
| `check_design_drift` | Returns detected drift as structured JSON |
| `sync_design_drift` | Synchronizes all detected units or one unit ID |
| `render_design_drift_report` | Returns PR-ready Markdown for sharing |
| `export_full_design` | Resolves drift and exports the complete design bundle |

## Outputs

- `.shitatame/spec-ir.json`: deterministic intermediate representation
- `docs/basic-design/*.md`: one Markdown document per detected unit
- Mermaid entity and state diagrams inside generated Markdown
- `docs/basic-design/INDEX.md`: document index
- `docs/basic-design/shitatame-delivery-bundle.json`: complete export input

## Settings

- `shitatame.docsDirectory`: generated Markdown directory; default is `docs/basic-design`
- `shitatame.autoDetectOnSave`: detect drift after supported source files are saved; default is `true`
- `shitatame.useLanguageModelSummaries`: use Copilot for short revision summaries when available; default is `true`

## Requirements and limits

- VS Code 1.105.0 or later
- A trusted workspace; untrusted workspaces are not supported
- One workspace root per VS Code window; the first root is used in a multi-root window
- Configured output paths must stay inside the workspace root
- The `CodeSpec Sync` display name uses the existing `ShunsukeF.shitatame` Marketplace ID and existing `.shitatame` data directory for installation compatibility

Source extraction is syntax-derived. CodeSpec Sync does not infer arbitrary business meaning. Human-authored purpose and operational notes inside protected Markdown markers are preserved; malformed marker pairs stop the write. When language-model summaries are enabled, detected drift can be sent through VS Code's Copilot model flow. Leave `shitatame.useLanguageModelSummaries` enabled only when that behavior is acceptable; deterministic summaries remain available when it is disabled or no model is available.

## License and support

[MIT License](https://github.com/furukawa658/vscode-chat-tools/blob/main/extensions/shitatame/LICENSE) · [GitHub Issues](https://github.com/furukawa658/vscode-chat-tools/issues)

## Feedback and support

- [Rate or review this extension](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.shitatame&ssr=false#review-details)
- [Report a problem](https://github.com/furukawa658/vscode-chat-tools/issues)
- [Star the repository](https://github.com/furukawa658/vscode-chat-tools)
