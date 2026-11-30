# Shitatame - Drift-Driven Basic Design Sync

Shitatame keeps basic-design specifications synchronized with supported source code without regenerating the complete document set on every save.

## Workflow

1. Run **Shitatame: Bootstrap Basic Design** once to establish a baseline.
2. Shitatame checks supported files on save and reports only external specification drift.
3. Use the status bar, Diagnostics, or CodeLens action to synchronize the affected unit.
4. Run **Shitatame: Export Full Basic Design** only when a complete bundle is needed.

## Extracted specifications

| Source | Extracted content |
| --- | --- |
| C# DTO, record, entity | Properties, types, required flags, DataAnnotations, XML summaries, FluentValidation |
| C# Minimal API | HTTP method, route, response status |
| TypeScript Zod | Fields, types, optional flags, min/max, regex |
| SQL DDL | Table columns, types, lengths, `NOT NULL` |

## Outputs

- `.shitatame/spec-ir.json`: deterministic intermediate representation
- `docs/basic-design/*.md`: one document per detected specification unit
- `docs/basic-design/INDEX.md`: document index
- `docs/basic-design/shitatame-delivery-bundle.json`: export input for Excel, Word, or other delivery renderers

Human-authored business purpose and operational notes inside protected Markdown markers are preserved during synchronization.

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

- `shitatame.docsDirectory`: generated Markdown directory
- `shitatame.autoDetectOnSave`: enable or disable save-time checks

## Notes

The first release intentionally uses deterministic syntax extraction. It does not claim that arbitrary business meaning can be inferred from code. Review generated text and preserve implementation decisions in the protected narrative sections.
