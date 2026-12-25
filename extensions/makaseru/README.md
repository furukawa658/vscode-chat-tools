[![Marketplace](https://vsmarketplacebadges.dev/version/ShunsukeF.makaseru-mcp.svg)](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.makaseru-mcp) [![Installs](https://vsmarketplacebadges.dev/installs/ShunsukeF.makaseru-mcp.svg)](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.makaseru-mcp) [![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://github.com/furukawa658/vscode-chat-tools/blob/main/LICENSE)

![TaskGate delegates, pauses, and verifies a bounded task](https://raw.githubusercontent.com/furukawa658/vscode-chat-tools/main/extensions/makaseru/makaseru-workflow.gif)

# TaskGate: bounded task delegation and verification

**Formerly Makaseru MCP.** For parent Copilot agents that need explicit scope and completion evidence. TaskGate registers a bounded task contract, lets a child agent execute or ask, and verifies file scope and criteria before reporting completion.

[日本語版](https://github.com/furukawa658/vscode-chat-tools/blob/main/extensions/makaseru/README.ja.md)

## Quick start

1. Install with `ext install ShunsukeF.makaseru-mcp`, reload VS Code, and approve the TaskGate MCP server when Copilot Chat requests it.
2. Run **TaskGate: Initialize Copilot Agent Rules** once, and configure `makaseru.allowedCommands` only for verification commands you intend to allow.
3. Open **TaskGate: Open Delegation Board** to monitor active tasks, or dispatch one with `makaseru_dispatch_subtask` and pass only its child handoff prompt.

## What's new in TaskGate 0.4.0

- **TaskGate Delegation Board:** real-time four-column task flow for queued, active/plan, gate/review, and verified work.
- **Qualification Leaderboard:** ranks only measured local three-question suite results and exports Markdown without sample scores.
- **VS Code Problems panel:** reports objective scope, plan-scope, and unreported-change violations with source locations.
- **Bounded retry feedback:** `taskgate.maxAutoRetries` applies only when the sole failure is `GATE_CMD_FAILED`; mixed, scope, evidence, plan, and policy failures are never auto-retried.
- **Compatibility:** Marketplace ID `ShunsukeF.makaseru-mcp`, MCP tool prefix `makaseru_*`, URI scheme `makaseru://`, and `makaseru.allowedCommands` remain unchanged.

## Requirements, privacy, and support

- Requires VS Code 1.105.0 or later, GitHub Copilot Chat with MCP approval, and a trusted workspace.
- Commands: **TaskGate: Show Status**, **TaskGate: Initialize Copilot Agent Rules**, and **TaskGate: Open Delegation Board**.
- `makaseru.allowedCommands` is the preserved command allowlist. `taskgate.maxAutoRetries` defaults to `2` and `taskgate.diagnosticsEnabled` defaults to `true`.
- Task state, scope, evidence, and status are stored locally per workspace; optional verification commands execute in that workspace under the configured allowlist.
- Secrets and evidence stay in the local MCP workflow, but task handoff text may be passed to another agent. Keep `parentSecret` in parent context and share only `childHandoffPrompt`.
- [Support and bug reports](https://github.com/furukawa658/vscode-chat-tools/issues). License: MIT.

## Current workflow safeguards

- Initialize Copilot instructions and parent/worker agent definitions without silently overwriting existing files.
- Require a reviewed implementation plan before sensitive or complex edits.
- Run explicit, virtual three-question qualification suites and inspect local role-specific recommendations.
- Continue through each lifecycle step with `nextStepHint` while preserving the parent/child tool contract.

## Why TaskGate?

Lightweight agents are fast and cost-effective, but unconstrained delegation can produce predictable failures:

- **Scope creep:** the agent modifies files outside the intended module or directory.
- **Silent guesswork:** the agent chooses an interpretation instead of stopping for a parent decision.
- **Premature completion:** the agent reports success without checking the actual Git diff, evidence, or test result.

TaskGate enforces a **Contract -> Execute or Ask -> Verify** lifecycle. The parent defines the boundary, the child executes or pauses, and the server checks the submitted result before it is accepted.

## How It Works

1. **Dispatch:** The parent registers one bounded task with acceptance criteria, allowed paths, and optional verification gates. TaskGate returns a `childHandoffPrompt` while keeping the `parentSecret` private.
2. **Execute or pause:** The child accepts the handoff with `makaseru_accept_subtask`. If the task is blocked or requires a choice, it calls `makaseru_ask_parent` instead of guessing.
3. **Verify:** The child submits changed files, evidence, line references, assumptions, and criterion results with `makaseru_complete_subtask`. TaskGate checks the submission against the task contract, workspace state, and configured gates before recording completion.

Unverified assumptions can move a task to `NEEDS_PARENT_REVIEW` instead of completing it automatically.

## Detailed setup

1. Install the extension from the VS Code Marketplace, or open Quick Open (`Ctrl+P` / `Cmd+P`) and run:

   ```text
   ext install ShunsukeF.makaseru-mcp
   ```

2. Configure the command names that verification gates may execute. The setting is a comma-separated string:

   ```json
   {
     "makaseru.allowedCommands": "cargo,npm,bun,pnpm,yarn,dotnet,pytest,python,go,git",
     "taskgate.maxAutoRetries": 2,
     "taskgate.diagnosticsEnabled": true
   }
   ```

3. Run **TaskGate: Initialize Copilot Agent Rules** from the Command Palette. The command adds a marked policy section to existing Copilot instructions and creates missing parent and worker agent definitions. Existing agent files are never overwritten without confirmation.
4. Ask your parent Copilot Chat agent to dispatch one bounded task with `makaseru_dispatch_subtask`. Set `requirePlanApproval: true` for complex or sensitive edits.
5. Pass only the returned `childHandoffPrompt` to the child agent. Keep `parentSecret` private in parent context.
6. For plan-gated work, the child submits `makaseru_submit_plan` before editing. The parent calls `makaseru_review_plan` to approve or request a revision.
7. Let the child execute or ask for a decision, then submit the result with `makaseru_complete_subtask`. Review any task that remains in `NEEDS_PARENT_REVIEW`.

For a new or unverified lightweight worker, the parent may call `makaseru_create_qualification_suite` before production delegation. The generated three tasks are explicitly marked as qualification mode, contain only virtual context, and never grant workspace access. Use `makaseru_get_agent_profile` after the suite; its recommendation never expands production `allowedScope` or bypasses plan and verification gates.

TaskGate responses include a `nextStepHint` so the parent and child can continue the lifecycle without selecting an unrelated file-editing tool. For every later parent-tool call, use the exact `taskId` and `parentSecret` from the dispatch result and the exact `questionId` returned by the child tool. In a multi-root window, dispatch may set `workspace` to an exact root path, unique folder label, or 12-character workspace hash. Omit it to use the primary workspace. Parent and child calls use the same single TaskGate MCP connection; the server routes the task ID to its workspace database. TaskGate reuses the same `parentSecret` for later tasks dispatched with the same `parentSessionId` in that workspace, so the parent can consistently inspect that session's board. Passing the exact `parentSecret` back to a parent tool is required; do not redact it, replace it with a sample value, or include it in child handoff text.

If TaskGate reports `PARENT_IDENTITY_MISMATCH`, repeat the call with the original task ID, parent secret, and parent session ID from the dispatch result. If that result is no longer available, dispatch a new task instead of inventing a replacement secret.

## MCP Tools

| Tool | Role | Purpose |
| --- | --- | --- |
| `makaseru_dispatch_subtask` | Parent | Register one bounded task with criteria, allowed scope, and optional gates. |
| `makaseru_create_qualification_suite` | Parent | Create an explicit three-question virtual screening suite. |
| `makaseru_get_agent_profile` | Parent | Read local role-specific qualification results and recommendations. |
| `makaseru_accept_subtask` | Child | Accept the handoff and retrieve the contract and first execution step. |
| `makaseru_submit_plan` | Child | Submit target files, approach, and uncertainties before plan-gated edits. |
| `makaseru_review_plan` | Parent | Approve a plan or return concrete revision feedback. |
| `makaseru_ask_parent` | Child | Pause and ask a concrete question when blocked or faced with a choice. |
| `makaseru_answer_question` | Parent | Answer an open question and resume the delegated task. |
| `makaseru_complete_subtask` | Child | Submit changed files, evidence, assumptions, and criterion results. |
| `makaseru_review_completion` | Parent | Inspect verification and resolve a task that needs review. |
| `makaseru_collect_report` | Parent | Retrieve the verified state, open questions, and final report. |
| `makaseru_list_tasks` | Parent | List active tasks and their current handoff state. |

## MCP Resources

- `makaseru://tasks/{taskId}/contract?handoffToken=...`
- `makaseru://tasks/{taskId}/state?handoffToken=...`
- `makaseru://board/active?parentSessionId=...&parentSecret=...`

Task resources expose only the child-visible contract and state. The parent board expands waiting and review tasks while keeping completed tasks compact. Resource responses never include `parentSecret` or `handoffToken`.

## Verification Gates

TaskGate stores task state in a SQLite-compatible database and verifies:

- task identity and state transitions;
- allowed file scope;
- actual workspace file changes;
- evidence for every acceptance criterion;
- file and line references;
- optional file-content and command-exit gates.

Verification commands are restricted to the command names configured by `makaseru.allowedCommands`. Objective checks run outside the database lock, and TaskGate rejects stale completion results if task state changes during verification.

## Workspace Isolation and Status

A VS Code window registers one TaskGate MCP server definition. That server routes task and parent identities to a distinct SQLite-compatible database for each resolved workspace path, so callers cannot accidentally select a different server definition for the parent and child. Cross-process file locking protects state transitions. Schema checks migrate supported databases while stopping on unknown future versions without modifying them.

The status bar shows the number of tasks waiting for a parent answer, waiting for review, and escalated. TaskGate publishes these counts to a secret-free status file and refreshes the display periodically.

## Requirements and support

- VS Code 1.105 or later.
- GitHub Copilot Chat with MCP tool approval enabled.
- A trusted workspace for task verification and optional verification commands.
- Bugs and requests: [GitHub Issues](https://github.com/furukawa658/vscode-chat-tools/issues).

## Security Note

Keep `parentSecret` private. Pass only `childHandoffPrompt` to the child agent. Task resources expose child-visible state without returning parent secrets or child handoff tokens.

## Feedback and support

- [Rate or review this extension](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.makaseru-mcp&ssr=false#review-details)
- [Report a problem](https://github.com/furukawa658/vscode-chat-tools/issues)
- [Star the repository](https://github.com/furukawa658/vscode-chat-tools)
