[![Marketplace](https://vsmarketplacebadges.dev/version/ShunsukeF.chizu-mcp.svg)](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.chizu-mcp) [![Installs](https://vsmarketplacebadges.dev/installs/ShunsukeF.chizu-mcp.svg)](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.chizu-mcp) [![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://github.com/furukawa658/vscode-chat-tools/blob/main/LICENSE)

![Chizu MCP - Codebase Map & Impact Tracing feature overview](https://raw.githubusercontent.com/furukawa658/vscode-chat-tools/main/extensions/chizu/media/readme/chizu-mcp-demo.gif)

Chizu maps only the symbols and impact evidence Copilot needs for the next change.

# Chizu MCP: codebase map and impact tracing

For Copilot Chat agents that need a bounded route through a codebase. Chizu maps files and symbols, traces callers and diff impact, and previews guarded edits before any optional apply step.

[日本語版](https://github.com/furukawa658/vscode-chat-tools/blob/main/extensions/chizu/README.ja.md)


## Quick start

1. Install with `ext install ShunsukeF.chizu-mcp` and reload VS Code if prompted.
2. Open a trusted workspace, approve the Chizu MCP server when Copilot Chat requests tool access, and let language extensions finish indexing.
3. Ask Copilot to read `chizu://workspace/map`, inspect relevant symbols, and trace callers before an edit; keep `chizu.allowEdits` disabled for read-only use.

## Requirements, privacy, and support

- Requires VS Code 1.105.0 or later, a trusted workspace, and installed language extensions for the languages you inspect.
- The contributed command is **Chizu MCP: Show Status**; `chizu.allowEdits` is the only configuration key and defaults to `false`.
- Source data travels through a loopback-only MCP channel to the approved connected client. Chizu does not send source to its own external service; the client remains responsible for later model use.
- Edits remain preview-only until both configuration and an explicit apply request enable them.
- [Support and bug reports](https://github.com/furukawa658/vscode-chat-tools/issues). License: MIT.

## Why Chizu?

Without structural guidance, an agent may search broadly, load entire files, and miss downstream callers. Chizu enforces a bounded workflow:

```text
1. Map    -> chizu_get_project_tree
2. Read   -> chizu_get_symbol_tree + chizu_read_file_range
3. Trace  -> chizu_find_symbol_callers + chizu_analyze_diff_impact
4. Guard  -> preview edits, validate diagnostics, roll back on failure
```

## What the Agent Sees

Instead of receiving thousands of unrelated lines, the agent gets a compact map of ranked files and symbols:

```text
src/
|-- core/
|   |-- engine.ts [rank: 0.92]
|   |   `-- class AnalysisEngine (12-148)
|   |       |-- buildGraph(root: string): Promise<Graph> (24-68)
|   |       `-- traceCallers(symbolId: string, depth?: number) (70-145)
|   `-- parser.ts [rank: 0.85]
|       `-- parseAstRanges(uri: Uri, lang: LangId) (15-92)
```

## Key Capabilities

### Navigate without whole-file bloat

- Build a `.gitignore`-aware workspace map with AST symbols, imports, and ranked files.
- Read at most 400 lines from a workspace-relative file.
- Resolve symbol ranges and type definitions through VS Code language services.
- Invalidate AST caches after edits, saves, deletes, and disk changes.

### Trace the blast radius before editing

- Walk incoming references with cycle detection, bounded depth, and a node cap.
- Map the current Git diff to changed AST symbols and their callers.
- Detect dependency cycles and evaluate optional forbidden-layer rules.

### Apply guarded edits with rollback

- Preview symbol replacements and workspace renames by default.
- Apply only after explicitly enabling `chizu.allowEdits` and requesting `apply: true`.
- Roll back when a syntax check or VS Code diagnostic shows a new error.

## Detailed setup

1. Install Chizu from the Marketplace or run:

   ```text
   ext install ShunsukeF.chizu-mcp
   ```

2. Open a workspace and let its language extensions finish indexing.
3. Add this to `.github/copilot-instructions.md` so Copilot Chat uses Chizu first:

   ```markdown
   ## Codebase Navigation
   - Before reading full files or editing code, inspect `chizu://workspace/map` or call `chizu_get_project_tree`.
   - Use `chizu_get_symbol_tree` and `chizu_read_file_range` for relevant symbol ranges.
   - Before changing shared symbols, call `chizu_find_symbol_callers` or `chizu_analyze_diff_impact`.
   ```

4. Ask Copilot Chat:

   > Read `chizu://workspace/map`, trace all callers of `updateSession`, and check architecture health before refactoring it.

5. Preview `chizu_replace_symbol_body` or `chizu_rename_symbol_safely`. Keep `chizu.allowEdits` disabled unless you intend to apply the reviewed change.

## Tool Reference

| Area | Tool | Result |
| :--- | :--- | :--- |
| Navigation | `chizu_get_project_tree` | Hierarchical workspace map with AST symbols, imports, and file rankings |
| Navigation | `chizu_get_symbol_tree` | Symbols, signatures, and zero-based ranges from Tree-sitter or VS Code |
| Navigation | `chizu_read_file_range` | Bounded source read, capped at 400 lines |
| Types | `chizu_get_symbol_type_context` | Type-definition location and bounded source range |
| Impact | `chizu_find_symbol_callers` | Bounded caller tree with `ready`, `timeout`, or `unavailable` status |
| Impact | `chizu_analyze_diff_impact` | Git diff symbols with affected callers |
| Architecture | `chizu_check_architecture_health` | File rankings, dependency cycles, and layer-rule violations |
| Edits | `chizu_replace_symbol_body` | Preview or replace one complete symbol body |
| Edits | `chizu_rename_symbol_safely` | Preview or apply a VS Code workspace rename |

### Resources and Prompt

- `chizu://workspace/map`: compact workspace and symbol map.
- `chizu://workspace/architecture`: dependency rankings, cycles, and layer violations.
- `chizu://workspace/diagnostics`: diagnostics from open workspace documents.
- `chizu-safe-change`: guided map, impact, preview, apply, and verification workflow.

## Supported Languages

Chizu includes Tree-sitter WASM parsers for TypeScript, TSX, JavaScript, JSX, Python, and C#. For any language with an active VS Code extension, language providers can supply references, type definitions, rename edits, fallback symbols, and diagnostics.

## Guardrails and Performance

- Caller traversal defaults to depth 2, supports at most depth 5, and returns at most 200 nodes.
- File trees are capped at 10,000 files and folded by directory depth.
- Cross-workspace references outside an open workspace root are not expanded.
- Reference, type-definition, and rename accuracy depends on the installed language extension and completed indexing.
- Diff analysis runs only the fixed `git diff --no-ext-diff --unified=0 HEAD --` command in the validated workspace root.

## Privacy and Safety

The extension runs a loopback-only bridge at `127.0.0.1` and protects each session with a random token. Source data travels through the local MCP channel to the connected client; Chizu does not send it to its own external service.

Paths must be workspace-relative and remain inside an open workspace root. The extension exposes typed VS Code operations, not a general shell or arbitrary file-write tool. Edits stay preview-only until `chizu.allowEdits` is enabled and `apply: true` is requested.

## Part of the Copilot Chat Context Suite

| Need | Extension |
| :--- | :--- |
| Continue a long chat in a fresh session | [Tsugi](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.tsugi) |
| Reuse lessons across sessions | [Kioku](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.kioku-search) |
| Turn repeated corrections into rules | [Ne](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.ne-memory) |
| Resume stalled tasks with a credit guard | [Eien](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.eien) |
| Install the coordinated workflow | [Copilot Chat Power Pack](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.vscode-chat-tools-pack) |

## Requirements and support

- VS Code 1.105 or later.
- A trusted workspace; Chizu does not support untrusted workspaces.
- Workspace language extensions and completed indexing improve reference, type, rename, and diagnostic accuracy.
- Bugs and requests: [GitHub Issues](https://github.com/furukawa658/vscode-chat-tools/issues).

## Feedback and Source

Open an issue or inspect the source at [furukawa658/vscode-chat-tools](https://github.com/furukawa658/vscode-chat-tools).
