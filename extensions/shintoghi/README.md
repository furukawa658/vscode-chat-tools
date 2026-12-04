# Shintoghi - Structural Hallucination Guard

[VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.shintoghi) · [GitHub Issues](https://github.com/furukawa658/vscode-chat-tools/issues)
Catch structurally inconsistent AI-generated code locally across VS Code, CLI, and MCP when code passes type checking but diverges from neighboring screens, handlers, services, or tests in the same folder.

[Japanese README](https://github.com/furukawa658/vscode-chat-tools/blob/main/extensions/shintoghi/README.ja.md)

## Installation

Launch VS Code Quick Open (`Ctrl+P` / `Cmd+P`), paste the command below, and press Enter:

```text
ext install ShunsukeF.shintoghi
```

No configuration is required for the default save-time scanning mode.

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

The VSIX bundles native binaries for Windows x64, macOS x64/arm64, and Linux x64/arm64.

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
- A packaged native binary for Windows x64, macOS x64 or arm64, or Linux x64 or arm64.
- Installed language extensions improve the Language Server gate and diagnostics.
- Bugs and requests: [GitHub Issues](https://github.com/furukawa658/vscode-chat-tools/issues).

## Source and license

Source and bug reports: [GitHub](https://github.com/furukawa658/vscode-chat-tools)

License: MIT
