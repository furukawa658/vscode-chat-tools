[![Marketplace](https://vsmarketplacebadges.dev/version/ShunsukeF.shintoghi.svg)](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.shintoghi) [![Installs](https://vsmarketplacebadges.dev/installs/ShunsukeF.shintoghi.svg)](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.shintoghi) [![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://github.com/furukawa658/vscode-chat-tools/blob/main/LICENSE)

![Shintoghi - AI Code Structural Guard feature overview](https://raw.githubusercontent.com/furukawa658/vscode-chat-tools/main/extensions/shintoghi/media/readme/shintoghi-demo.gif)

AGENT GUARD now ships as one extension while preserving the existing Shintoghi Marketplace ID and commands.

# AGENT GUARD - Shintoghi

For AI coding agents that need one install for structural review, compact context, reasoning-loop detection, and bounded multi-model escalation. `ShunsukeF.shintoghi` is the only extension new users need to install.

[日本語版](https://github.com/furukawa658/vscode-chat-tools/blob/main/extensions/shintoghi/README.ja.md)

## Quick start

1. Install once: `ext install ShunsukeF.shintoghi`.
2. Trust the workspace, start the MCP servers, and approve the tools.
3. Use the existing Shintoghi commands or let the agent call ContextTrim, THINK-X-RAY, and Hyogi tools from the same extension.

## Four guards in one extension

- **Shintoghi:** compares changed code with sibling implementations and returns a deterministic structural verdict.
- **ContextTrim:** compresses logs and file reads, anchors the task, and blocks repeated command-failure loops.
- **THINK-X-RAY:** records hypotheses, edits, executions, scope drift, and checkpoints in a local cognitive trace.
- **Hyogi:** runs one Architect-Critic-Facilitator council after repeated failures or a major decision fork.

Existing Shintoghi settings, commands, MCP provider IDs, and the `ShunsukeF.shintoghi` Marketplace ID remain unchanged.

## Migration

AGENT GUARD PACK is retired. New installations should use only `ShunsukeF.shintoghi`.

If ContextTrim, THINK-X-RAY, or Hyogi is already installed separately, AGENT GUARD pauses the matching integrated module and shows a migration notice. Uninstall the separate extension to remove duplicate registration and use the integrated module. Their existing settings and tool names are preserved inside Shintoghi.

## Structural guard quick start

1. Save a configured source file, or run **Shintoghi: Scan Current File**.
2. Review the Problems entry and the closest reference.
3. Align, abstain, or continue based on the verdict; a structural outlier is not proof that runtime behavior is incorrect.

## Use Shintoghi when

- An AI-generated file passes syntax or type checking but looks unlike neighboring implementations.
- A coding agent needs a machine-readable guard before repeating a failed edit or comparing implementation candidates.
- A code review needs one concrete sibling reference instead of another subjective rewrite.

## What you get

- A deterministic local outlier verdict with a closest reference file.
- A loop guard that blocks repeated checks of unchanged outlier content.
- Fixed JSON for hooks and reports, plus MCP tools that AI agents can call directly.
- An optional Copilot explanation only after a structural outlier is confirmed.

## Requirements, privacy, and support

- Requires VS Code 1.105.0 or later and a bundled supported-platform native binary. Language extensions improve the initial diagnostics gate.
- Commands: scan current file, scan workspace, copy the last verdict JSON, and toggle automatic scanning.
- The deterministic scan is local. File contents reach a VS Code Copilot language model only when `shintoghi.enableSubagentExplanation` is explicitly enabled after an outlier is confirmed.
- With fewer than `shintoghi.minReferenceFiles` siblings, or when an input is outside supported limits, Shintoghi abstains instead of guessing.
- A structural outlier is evidence for comparison, not proof of incorrect behavior. Confirm the finding against the requirements and relevant tests.
- [Support and bug reports](https://github.com/furukawa658/vscode-chat-tools/issues). License: MIT.

## Three-stage verification

Shintoghi uses a staged pipeline to avoid unnecessary model calls and keep local checks fast:

1. **Language Server gate:** Existing VS Code diagnostics are checked first. If a language-server error is present, Shintoghi skips both the native analyzer and any model call.
2. **Local structural analysis:** A pure-Rust core compares the target file with sibling files in the same folder using deterministic 256-dimensional BLAKE3 feature hashes, low-rank SVD residuals, and leave-one-out conformal p-values. It also identifies the closest reference file.
3. **Optional Copilot explanation:** A Copilot language model is called only for confirmed outliers and only when `shintoghi.enableSubagentExplanation` is enabled.

The native core runs entirely on the local machine. File contents are sent to a language model only for the optional third stage, which is disabled by default.

> A Shintoghi warning indicates a structural outlier relative to sibling files, not proof of incorrect runtime behavior. Review the suggested reference file and your requirements before changing code. When too few sibling peers are available, Shintoghi abstains. The conformal p-value depends on the number and representativeness of calibration peers; it is not the probability that the code is correct.

## VS Code usage

- **Save-time scanning:** Automatically inspect saved files that match configured extensions.
- **Problems panel integration:** Show detected outliers with a link to the closest reference file.
- **Status bar readout:** Display the current residual and cumulative detected and corrected counts.
- **Loop guard:** Suppress repeated checks of identical content through BLAKE3 content hashing.
- **Workspace audits:** Scan a bounded number of files and show residual reduction after an outlier is aligned.

| Command | Details |
| --- | --- |
| `Shintoghi: Scan Current File` | Analyze the active configured source file |
| `Shintoghi: Scan Workspace` | Analyze a bounded number of configured files |
| `Shintoghi: Copy Last Verdict JSON` | Copy the latest verdict for hooks or reports |
| `Shintoghi: Toggle Automatic Scanning` | Enable or disable save-time scanning |

## CLI and MCP

The Marketplace publishes a platform-targeted VSIX for Windows x64, macOS x64/arm64, and Linux x64/arm64. Each package includes only the native runtime for its target platform.

```text
shintoghi check-file path/to/update.ts
shintoghi verify path/to/update.ts
shintoghi scan path/to/folder
shintoghi mcp
```

`check-file` exits with code `2` for the first detected outlier and returns code `0` when the same unchanged content is inspected again under the loop guard. It always emits a fixed JSON payload.

The MCP server exposes:

- `verify_file`: Analyze one file and return the structural verdict and recommended action.
- `verify_and_rank_candidates`: Rank candidate implementations by SVD residual reward and UCB1 strategy history.

## Verdict JSON

```json
{
  "verdict": "outlier",
  "action": "READ_REFERENCE_AND_ALIGN",
  "file": "src/screens/update.ts",
  "reference": "src/screens/create.ts",
  "reference_count": 3,
  "residual": 0.18,
  "threshold": 0.08,
  "p_value": 0.2,
  "alpha": 0.05,
  "content_hash": "...",
  "loop_guard": "blocked-once"
}
```

## Settings

| Setting | Default | Description |
| --- | --- | --- |
| `shintoghi.enabled` | `true` | Enable save-time scanning |
| `shintoghi.targetExtensions` | `ts`, `tsx`, `cs`, `rs`, `py`, `go` | Extensions compared with sibling files |
| `shintoghi.minReferenceFiles` | `3` | Minimum sibling count before a verdict |
| `shintoghi.alpha` | `0.05` | Conformal significance level |
| `shintoghi.rankK` | `3` | Rank of the SVD reference subspace |
| `shintoghi.enableSubagentExplanation` | `false` | Explain confirmed outliers with Copilot only |
| `shintoghi.maxReferenceFiles` | `40` | Sibling-file cap for one scan |
| `shintoghi.maxFileBytes` | `200000` | Maximum bytes read for one sibling file |
| `shintoghi.maxFolderScanFiles` | `200` | Maximum files checked by a workspace scan |

## Requirements and support

- VS Code 1.105 or later.
- A platform-targeted VSIX containing the native Shintoghi and ContextTrim runtime for Windows x64, macOS x64/arm64, or Linux x64/arm64.
- Installed language extensions improve the Language Server gate and diagnostics.
- Bugs and requests: [GitHub Issues](https://github.com/furukawa658/vscode-chat-tools/issues).

## Source and license

Source and bug reports: [GitHub](https://github.com/furukawa658/vscode-chat-tools)

License: MIT
