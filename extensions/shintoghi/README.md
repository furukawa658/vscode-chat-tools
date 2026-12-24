[![Marketplace](https://vsmarketplacebadges.dev/version/ShunsukeF.shintoghi.svg)](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.shintoghi) [![Installs](https://vsmarketplacebadges.dev/installs/ShunsukeF.shintoghi.svg)](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.shintoghi) [![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://github.com/furukawa658/vscode-chat-tools/blob/main/LICENSE)

# Agent Guardians

For AI coding agents that need one local guardrail across secrets, code structure, boundary coverage, context, reasoning, and decisions. One installation provides six focused Guardians and one unified status bar.

[日本語版](https://github.com/furukawa658/vscode-chat-tools/blob/main/extensions/shintoghi/README.ja.md)

## Quick start

1. Install once: `ext install ShunsukeF.shintoghi`.
2. Trust the workspace, start the MCP providers, and approve the requested tools.
3. Use the `Agent Guardians` status-bar item to open a Guardian action, or let the coding agent call the MCP tools directly.

> The Marketplace identifier remains `ShunsukeF.shintoghi` so existing installations receive this rebrand as an update. Version 2 removes the previous product names and public configuration, command, provider, and tool identifiers.

## Six Guardians

| Guardian | Responsibility | Main user-facing operations |
| --- | --- | --- |
| **Secret Guard** | Seals credentials and PII before agent-readable output, restores registered placeholders for guarded writes, and audits unsealed values | `secret_read_file`, `secret_write_file`, `secret_exec_command`, `secret_audit_workspace` |
| **Code Guard** | Compares a source file with sibling implementations and reports a deterministic structural outlier with a reference file | `agentGuardians.code.scanDocument`, `agentGuardians.code.scanFolder` |
| **Boundary Guard** | Finds exact uncovered TypeScript/Zod/C# edge cases, cross-layer contract drift, and redundant tests | `agentGuardians.boundary.scanDocument`, `agentGuardians.boundary.verifyFourTier` |
| **Context Guard** | Trims large logs and reads, records bounded evidence, and stops repeated unchanged failures | `agentGuardians.context.setupAgentInstructions`, `agentGuardians.context.selectExecutionGateMode` |
| **Reasoning Guard** | Records hypotheses, edits, executions, drift, and checkpoints in a local cognitive trace | `reasoning_anchor`, `reasoning_hypothesize`, `reasoning_scan`, `reasoning_checkpoint` |
| **Decision Guard** | Runs a bounded Architect-Critic-Facilitator review for a blocked fix or major design fork | `decision_review` |

## Unified status bar

Agent Guardians installs one `$(shield-check) Guardians 6/6` item. It changes to a warning or error state when a Guard reports an issue, and clicking it opens actions for all six Guardians.

The integrated module status indicators remain hidden, so multiple installed Guard extensions do not add competing status-bar items.

## Secret Guard

Secret Guard replaces supported secret and PII patterns with reversible placeholders before returning text to an agent. Mappings are encrypted with AES-256-GCM in `.vscode/agent-guardians.secret.enc`; the workspace key stays in VS Code Secret Storage.

- `agentGuardians.secret.auditWorkspace`: returns file paths, counts, and rule types without matched values.
- `agentGuardians.secret.toggleGhostMask`: masks sensitive lines in the active editor.
- `agentGuardians.secret.purgeVault`: deletes local placeholder mappings after confirmation.
- Command execution is disabled by default and requires an exact executable allowlist plus an explicit `confirmed: true` tool argument.

Project-specific rules and exact allowlist entries live in `.agent-guardians.json`:

```json
{
  "extraRules": [
    { "type": "INTERNAL_TENANT_ID", "regex": "\\bTNT-[0-9]{8}\\b" }
  ],
  "allowlist": ["dummy-test-key"]
}
```

## Code Guard

Code Guard uses a staged local pipeline:

1. Existing Language Server diagnostics are checked first.
2. A bundled Rust core compares the target with sibling files using deterministic feature hashing, low-rank residuals, and conformal outlier checks.
3. An optional Copilot explanation runs only for a confirmed structural outlier when explicitly enabled.

A structural outlier is comparison evidence, not proof of incorrect runtime behavior. Confirm it against requirements and tests.

## Boundary Guard

Boundary Guard turns implementation constraints into exact $N-1$, $N$, and $N+1$ candidates. It compares them with existing Vitest/Jest or xUnit coverage, checks normalized TypeScript, OpenAPI, C#, and database contracts, and reports duplicate or tautological tests without deleting them.

If the standalone `ShunsukeF.yubisashi` extension is installed, Agent Guardians uses that installation for Boundary Guard actions instead of registering a second analysis loop. New users can install Agent Guardians alone; the existing Marketplace identifier and repository name remain unchanged.

## Configuration

All settings now use the `agentGuardians.*` namespace:

| Area | Settings |
| --- | --- |
| Code Guard | `agentGuardians.code.enabled`, `targetExtensions`, `minReferenceFiles`, `alpha`, `rankK`, `enableSubagentExplanation` |
| Boundary Guard | `agentGuardians.boundary.enabled`, `maxTestFiles` |
| Context Guard | `agentGuardians.context.executionGuard.*`, `handoff.enabled`, `pwshPath` |
| Secret Guard | `agentGuardians.secret.commandExecution.*`, `audit.maxFiles` |
| Reasoning Guard | `agentGuardians.reasoning.enabled`, `autoCapture` |
| Decision Guard | `agentGuardians.decision.autoExportAdr`, `adrDirectory` |

## MCP providers

The extension contributes six MCP providers:

- `agent-guardians.secret`
- `agent-guardians.code`
- `agent-guardians.boundary`
- `agent-guardians.context`
- `agent-guardians.reasoning`
- `agent-guardians.decision`

## Privacy and limits

- The deterministic Code Guard scan, Boundary Guard analysis, and Secret Guard redaction run locally.
- Secret Guard supports UTF-8 workspace files up to 2 MB and rejects workspace or symlink escapes.
- Multi-root windows currently use the first workspace folder for Secret Guard storage and operations; virtual workspaces are unsupported.
- The encrypted vault is not a password manager or backup. Purging it makes existing placeholders unrecoverable.
- Pattern detection is not a formal proof. Review false negatives for proprietary or previously unseen secret formats.
- Restored command arguments can be visible to local process inspection or program-side logs.

## Requirements

- VS Code 1.105 or later.
- A trusted local workspace.
- A platform-targeted VSIX for Windows x64, macOS x64/arm64, or Linux x64/arm64.

Source and support: [GitHub](https://github.com/furukawa658/vscode-chat-tools). License: MIT.
