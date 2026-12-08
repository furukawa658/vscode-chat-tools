![Shitatame - Drift-Driven Basic Design Sync feature overview](https://raw.githubusercontent.com/furukawa658/vscode-chat-tools/main/extensions/shitatame/media/readme/shitatame-demo.gif)

Shitatame keeps basic design synchronized with C#, TypeScript, and SQL evidence.

# Shitatame - Drift-Driven Basic Design Sync

[Install from the VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.shitatame) · [Source and issues](https://github.com/furukawa658/vscode-chat-tools/issues)

## Quick start

```text
ext install ShunsukeF.shitatame
```

1. Install the extension and reload VS Code if prompted.
2. Open a workspace and complete any VS Code trust or tool-approval prompt shown for this extension.
3. Open the Command Palette and run **Shitatame: Bootstrap Basic Design**.


## Requirements and support

- VS Code 1.105.0 or later
- A trusted workspace; untrusted workspaces are not supported.
- Bugs and requests: [GitHub Issues](https://github.com/furukawa658/vscode-chat-tools/issues)

Shitatame keeps basic-design specifications synchronized with supported source code without regenerating the complete document set on every save. It uses packaged Tree-sitter WASM parsers for C# and TypeScript and a structured SQL parser for TransactSQL CREATE TABLE statements.

## Workflow

1. Run **Shitatame: Bootstrap Basic Design** once to establish a baseline.
2. Shitatame checks supported files on save and reports only external specification drift.
3. Use the status bar, Diagnostics, or CodeLens action to synchronize the affected unit.
4. Run **Shitatame: Export Full Basic Design** only when a complete bundle is needed.

## Extracted specifications

| Source | Extracted content |
| --- | --- |
| C# DTO, record, entity | Properties, positional records, types, required flags, DataAnnotations, XML summaries, cross-file FluentValidation |
| C# Minimal API | HTTP method, route, response status, request and response type references |
| C# state changes | Status guard-to-assignment transitions |
| TypeScript Zod | Fields, JSDoc logical names, types, optional flags, min/max, regex |
| SQL DDL | TransactSQL CREATE TABLE columns, types, lengths, `NOT NULL` |

## Outputs

- `.shitatame/spec-ir.json`: deterministic intermediate representation
- `docs/basic-design/*.md`: one document per detected specification unit
- Mermaid entity and state diagrams inside generated Markdown
- `docs/basic-design/INDEX.md`: document index
- `docs/basic-design/shitatame-delivery-bundle.json`: export input for Excel, Word, or other delivery renderers

Human-authored business purpose and operational notes inside protected Markdown markers are preserved during synchronization. Malformed marker pairs stop the write instead of overwriting narrative content. Configured output paths must remain inside the selected workspace root.

## MCP tools

Shitatame registers these MCP tools for supported coding agents:

- `check_design_drift`
- `sync_design_drift`
- `export_full_design`

## Commands

- `Shitatame: Bootstrap Basic Design`
- `Shitatame: Check Design Drift`
- `Shitatame: Sync Detected Design Drift`
- `Shitatame: Export Full Basic Design`
- `Shitatame: Open Design Sync Menu`

## Settings

- `shitatame.docsDirectory`: generated Markdown directory, also passed to the MCP server
- `shitatame.autoDetectOnSave`: enable or disable save-time checks
- `shitatame.useLanguageModelSummaries`: use Copilot for revision-history summaries when available; deterministic fallback remains enabled

## Notes

Shitatame manages one workspace root per VS Code window and shows a warning in multi-root workspaces. Keep the Shitatame target project as the first workspace root.

Shitatame does not infer arbitrary business meaning from code. It records syntax-derived facts deterministically and uses optional model summaries only for concise revision text. Review generated documents and preserve implementation decisions in the protected narrative sections.
