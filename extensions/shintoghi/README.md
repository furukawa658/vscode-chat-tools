[![Marketplace](https://vsmarketplacebadges.dev/version/ShunsukeF.shintoghi.svg)](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.shintoghi) [![Installs](https://vsmarketplacebadges.dev/installs/ShunsukeF.shintoghi.svg)](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.shintoghi) [![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://github.com/furukawa658/vscode-chat-tools/blob/main/LICENSE)

![Agent Guardians blocks a secret-file read, a destructive command, or a repeated failure before the agent continues](https://raw.githubusercontent.com/furukawa658/vscode-chat-tools/main/extensions/shintoghi/media/agent-guardians-demo.gif)

# Agent Guardians: Secret & Safety Guardrails for AI Agents

Stop a coding agent from leaking likely secrets and looping on failures. Agent Guardians adds enforceable Copilot hooks, a privacy-preserving first audit, and seven local Guard MCP providers for secrets, code structure, boundary coverage, context, reasoning, decisions, and issue readiness.

[日本語版](https://github.com/furukawa658/vscode-chat-tools/blob/main/extensions/shintoghi/README.ja.md)

## Quick start: install to first blocked action

1. Install once: `ext install ShunsukeF.shintoghi`.
2. Run **Secret Guard: Audit Workspace** to count files with unsealed values. The result never prints the values.
3. Run **Agent Guardians: Enable Copilot Enforcement**, review the user-profile hook command, and start a fresh Copilot session.
4. Ask Copilot to read a `.env` file or run a destructive command. Agent Guardians shows a denial reason before the agent receives the file or runs the command.

> The hook command runs with the current user context and is disabled until you confirm **Install Hooks**. The Marketplace identifier remains `ShunsukeF.shintoghi` so existing installations receive updates.

## Seven Guardians

| Guardian | Responsibility | Main user-facing operations |
| --- | --- | --- |
| **Secret Guard** | Seals credentials and PII before agent-readable output, restores registered placeholders for guarded writes, and audits unsealed values | `secret_read_file`, `secret_write_file`, `secret_exec_command`, `secret_audit_workspace` |
| **Code Guard** | Compares a source file with sibling implementations and reports a deterministic structural outlier with a reference file | `agentGuardians.code.scanDocument`, `agentGuardians.code.scanFolder` |
| **Boundary Guard** | Finds exact uncovered TypeScript/Zod/C# edge cases, cross-layer contract drift, and redundant tests | `agentGuardians.boundary.scanDocument`, `agentGuardians.boundary.verifyFourTier` |
| **Context Guard** | Trims large logs and reads, records bounded evidence, and stops repeated unchanged failures | `agentGuardians.context.setupAgentInstructions`, `agentGuardians.context.selectExecutionGateMode` |
| **Reasoning Guard** | Records hypotheses, edits, executions, drift, and checkpoints in a local cognitive trace | `reasoning_anchor`, `reasoning_hypothesize`, `reasoning_scan`, `reasoning_checkpoint` |
| **Decision Guard** | Runs a bounded Architect-Critic-Facilitator review for a blocked fix or major design fork | `decision_review` |
| **Issue Readiness Guard** | Checks a GitHub issue draft for missing evidence, scope, environments, compatibility decisions, and unresolved items before it is filed | `agentGuardians.issue.inspectDraft`, `issue_readiness_inspect` |

## Unified status bar

Agent Guardians installs one `$(shield-check) Guardians 7/7` item. It changes to a warning or error state when a Guard reports an issue, and clicking it opens actions for all seven Guardians.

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
  "allowlist": ["dummy-test-key"],
  "hooks": {
    "protectedFilesEnabled": true,
    "destructiveCommandsEnabled": true,
    "repeatFailureThreshold": 3,
    "allowlist": ["config/example.env"],
    "protectedFilePatterns": ["(^|/)internal-credentials\\.json$"]
  }
}
```

## Copilot enforcement and defense reports

The opt-in user hook runs on `preToolUse` and `postToolUse` in a Copilot session. It can deny reads of likely secret files, destructive commands, and commands that failed unchanged at the configured threshold. Failure history stores command fingerprints, not command text, and defense reports store aggregate counts only.

- `Agent Guardians: Show Defense Report` summarizes blocked operations.
- `Agent Guardians: Export Defense Report` writes a shareable local SVG without prompts, arguments, or secret values.
- `Agent Guardians: Disable Copilot Enforcement` removes only the files created by this extension.
- Teams can also install the `agent-guardians@vscode-chat-tools` Agent Plugin to load the same hook from a supported plugin marketplace.

Hooks are an additional control, not a complete sandbox. A shell command can still encode or transform a file read; the hook timeout falls through to normal permissions. Keep secrets in a dedicated secret manager and protect repository access separately. Hook execution requires a trusted workspace and Node.js on the agent execution host.

## Code Guard

Code Guard uses a staged local pipeline:

1. Existing Language Server diagnostics are checked first.
2. A bundled Rust core compares the target with sibling files using deterministic feature hashing, low-rank residuals, and conformal outlier checks.
3. An optional Copilot explanation runs only for a confirmed structural outlier when explicitly enabled.

A structural outlier is comparison evidence, not proof of incorrect runtime behavior. Confirm it against requirements and tests.

## Boundary Guard

Boundary Guard turns implementation constraints into exact $N-1$, $N$, and $N+1$ candidates. It compares them with existing Vitest/Jest or xUnit coverage, checks normalized TypeScript, OpenAPI, C#, and database contracts, and reports duplicate or tautological tests without deleting them.

If the standalone `ShunsukeF.yubisashi` extension is installed, Agent Guardians uses that installation for Boundary Guard actions instead of registering a second analysis loop. New users can install Agent Guardians alone; the existing Marketplace identifier and repository name remain unchanged.

## Issue Readiness Guard

Issue Readiness Guard checks whether a draft is ready to be implemented: purpose, current and expected behavior, acceptance criteria with a verification method each, scope and out of scope, environment matrix, compatibility decisions, unresolved items, ambiguous wording, and credential-like text. Rules are deterministic and local; no model or GitHub API is called. **A ready result does not prove the issue is correct.** A human still approves it.

Commands work on the active Markdown editor, a selection, or a chosen file. The title comes from front matter, a leading `# ` heading, or an input box.

| Command | Behavior |
| --- | --- |
| `Issue Readiness Guard: Inspect Issue Draft` | Lists blockers, warnings, and questions |
| `Issue Readiness Guard: Preview Missing Sections` | Shows a diff with placeholder sections; original text is unchanged |
| `Issue Readiness Guard: Apply Selected Sections` | Appends the sections you pick, only after you confirm |
| `Issue Readiness Guard: Copy Last Result JSON` | Copies the structured result |
| `Issue Readiness Guard: Install gh issue Hook` | Writes a repository hook to `.github/hooks` after showing the configuration and asking |

MCP tools `issue_readiness_inspect` and `issue_readiness_preview` return the same result and write nothing.

Example draft that reaches `ready`:

```markdown
## Purpose
Spreadsheet users should not repair garbled text.
## Current behavior
Exports are UTF-8 without a BOM.
## Expected behavior
Exports start with a BOM.
## Acceptance criteria
- [ ] The first three bytes are the BOM. Verify: `bun test tests/export.test.ts`
## Scope
- CSV export on the list page
## Out of scope
- Import
## Environments
| Environment | What is verified |
| --- | --- |
| Windows | Open in a spreadsheet |
```

### gh issue hook (opt-in)

The hook runs on Copilot `preToolUse` for `gh issue create` and `gh issue edit`:

- Blockers deny the command and list what is missing. Warnings and questions ask for your approval. A ready draft gets no decision, so normal permissions apply.
- Pass the body with `--body-file` pointing to a file inside the repository. `--body`, standard input, editor, web, and template input are denied. So are links, paths outside the repository, files over 2 MB, and commands that run something else before `gh issue` in the same line.
- Try it without Copilot: `node .github/hooks/agent-guardians-issue-readiness.cjs --dry-run "gh issue create --title T --body-file draft.md"`.
- Requires Node.js. If the hook **times out (10 s), Copilot continues with its normal permission flow**. It does not inspect `gh api`, `curl`, the web UI, or aliases, so it is a guard rail rather than a sandbox. In unattended sessions, an approval request is treated as a denial.

### Policy

Override defaults per project in `.agent-guardians.json`. Invalid settings are ignored with a warning and the defaults apply. Policy cannot run commands or add patterns.

```json
{
  "issueReadiness": {
    "enabled": true,
    "minimumAcceptanceItems": 1,
    "requireEvidencePerAcceptance": true,
    "requireEnvironmentMatrix": true,
    "requireScope": true,
    "requireOutOfScopeWhenContractChanges": true,
    "unresolvedUnknownsBlock": true,
    "requiredFields": [],
    "ignoredRules": []
  }
}
```

Detection is keyword based for Japanese and English headings and can miss or over-report items. Use `ignoredRules` for rules that do not fit your project; `secret-like-content` cannot be ignored.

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
| Issue Readiness Guard | `agentGuardians.issue.enabled` |

## MCP providers

The extension contributes seven MCP providers:

- `agent-guardians.secret`
- `agent-guardians.code`
- `agent-guardians.boundary`
- `agent-guardians.context`
- `agent-guardians.reasoning`
- `agent-guardians.decision`
- `agent-guardians.issue`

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

## Feedback and support

- [Rate or review this extension](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.shintoghi&ssr=false#review-details)
- [Report a problem](https://github.com/furukawa658/vscode-chat-tools/issues)
- [Star the repository](https://github.com/furukawa658/vscode-chat-tools)
