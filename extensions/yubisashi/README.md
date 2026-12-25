[![Marketplace](https://vsmarketplacebadges.dev/version/ShunsukeF.yubisashi.svg)](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.yubisashi) [![Installs](https://vsmarketplacebadges.dev/installs/ShunsukeF.yubisashi.svg)](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.yubisashi) [![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://github.com/furukawa658/vscode-chat-tools/blob/main/LICENSE)

![Boundary Guard - Edge Case Coverage & Contract Checks feature overview](https://raw.githubusercontent.com/furukawa658/vscode-chat-tools/main/extensions/yubisashi/media/readme/yubisashi-demo.gif)

Boundary Guard (Yubisashi) connects edge cases, boundary coverage, contract drift, and focused tests in one evidence view. It is also included as the sixth Guard in [Agent Guardians](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.shintoghi).

# Boundary Guard (Yubisashi): exact edge-case coverage and contract checks

For teams testing TypeScript, Zod, OpenAPI, C#, and database constraints. Yubisashi extracts exact boundary candidates, compares existing coverage, checks normalized cross-layer drift, and reports redundant tests without deleting them.

[日本語版](https://github.com/furukawa658/vscode-chat-tools/blob/main/extensions/yubisashi/README.ja.md)


## Quick start

1. Install with `ext install ShunsukeF.yubisashi` and reload VS Code if prompted.
2. Open a trusted workspace containing TypeScript/Zod or C# source and run **Yubisashi: Scan Boundary Values**.
3. Review uncovered values, then use **Yubisashi: Verify 4-Tier Contract Drift** or **Yubisashi: Run Focused Vitest/xUnit** as needed.

## Requirements, privacy, and support

- Requires VS Code 1.105.0 or later. Focused tests require the project's local Vitest or xUnit tooling.
- Commands: scan boundary values, refresh workspace coverage, verify four-tier drift, and run a focused Vitest/xUnit test.
- Analysis and MCP tools are local and read-only. Focused command execution uses a fixed command and exact test filter; it never falls back to the full suite.
- Unsupported expressions, unresolved references, custom validators, and complex dialects are omitted conservatively. Pruning only reports suggestions.
- [Support and bug reports](https://github.com/furukawa658/vscode-chat-tools/issues). License: MIT.

Boundary bugs hide where constraints change: `<` versus `<=`, `VARCHAR(30)` versus an OpenAPI `maxLength: 50`, or a test suite that repeats normal values but misses the exact edge. Yubisashi deterministically extracts those boundaries and shows what is still unverified.

Named after **Yubisashi Kakunin** (pointing and calling), Yubisashi turns the critical value into an explicit, reviewed check instead of asking an LLM to guess a test matrix.

[Japanese README](https://github.com/furukawa658/vscode-chat-tools/blob/main/extensions/yubisashi/README.ja.md)

## Core workflow

1. **Extract:** Parse TypeScript comparisons and Zod number, string, and array constraints into exact candidates such as $N-1$, $N$, and $N+1$.
2. **Match:** Scan Vitest/Jest test blocks and classify each candidate as covered or uncovered.
3. **Show:** Display warnings, hovers, status-bar counts, and CodeLens coverage labels in the editor.
4. **Inject:** Copy a scoped Vitest `it.each` or xUnit `[Theory]` scaffold, or insert it into a selected test file. The production call remains explicit for review.
5. **Run:** Execute one Vitest file with one exact `-t` filter, or one xUnit project with one `FullyQualifiedName` filter, instead of running the whole suite.
6. **Cross-check:** Compare normalized TypeScript/Zod, OpenAPI, C#/FluentValidation/EF Core, and SQL/EF Migration constraints.
7. **Prune safely:** Report duplicate inputs, tautologies, and non-boundary bloat. Yubisashi never deletes a test automatically.

## Typed boundary extraction

- Numeric operators: `<`, `<=`, `>`, `>=`, `==`, `===`, `!=`, `!==`
- Exact decimal and exponent candidates, with unsafe integers rejected instead of rounded
- Zod `.min()`, `.max()`, `.gt()`, `.gte()`, `.lt()`, `.lte()`, `.length()`, `.positive()`, `.negative()`, `.nonnegative()`, `.nonpositive()`
- Actual string values for string lengths and actual arrays for array lengths
- Non-Zod objects with similarly named methods are ignored

## Four-tier contract audit

Yubisashi reads:

- TypeScript and Zod constraints
- OpenAPI JSON/YAML `minimum`, `maximum`, `minLength`, `maxLength`, `minItems`, `maxItems`
- C# FluentValidation rules and EF Core `HasMaxLength`
- SQL DDL and EF Core migration length constraints

Drift is reported only when normalized keys and constraint kinds agree. Unmatched fields stay unmatched rather than being guessed.

## MCP for coding agents

The bundled stdio MCP server exposes read-only tools:

| Tool | Result |
| --- | --- |
| `get_boundary_gaps` | Exact uncovered TypeScript/Zod candidates from existing tests |
| `verify_4tier_boundaries` | Normalized cross-layer drift records |
| `prune_redundant_tests` | Duplicate, tautology, and bloat suggestions; no file mutation |

## Commands and settings

| Command or setting | Details |
| --- | --- |
| `Yubisashi: Scan Boundary Values` | Refresh the active document and report boundary count. |
| `Yubisashi: Refresh Workspace Coverage` | Re-scan open documents against workspace tests. |
| `Yubisashi: Verify 4-Tier Contract Drift` | Print normalized drift records to the output channel. |
| `Yubisashi: Run Focused Vitest/xUnit` | Run one selected Vitest file or xUnit project with one exact test-name filter. |
| Quick Fix: Copy/Insert Vitest scaffold | Copy or insert a reviewed `it.each` boundary scaffold. |
| `yubisashi.enabled` | Enable or disable analysis. Default: `true`. |
| `yubisashi.maxTestFiles` | Maximum test files scanned. Default: `500`. |

## Safety and current limits

All analysis is local. Test-file reads are limited to eight concurrent operations so large workspaces do not exhaust file handles. Unsupported expressions, dynamic constraints, custom validators, and unresolved domain mappings are omitted instead of fabricated. Pruning is diagnostic-only. Focused execution requires a local Vitest binary and never falls back to a full-suite run. Complex C# inheritance, custom SQL dialects, and arbitrary OpenAPI references remain conservative omissions.

Bugs and requests: [GitHub Issues](https://github.com/furukawa658/vscode-chat-tools/issues). License: MIT.

## Feedback and support

- [Rate or review this extension](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.yubisashi&ssr=false#review-details)
- [Report a problem](https://github.com/furukawa658/vscode-chat-tools/issues)
- [Star the repository](https://github.com/furukawa658/vscode-chat-tools)
