# Changelog

## 0.4.1

- Improve Marketplace discovery with task delegation, planning, scope-control, and verification search terms.
- Add review, issue, and repository feedback links to the Marketplace README.

## 0.4.0

- Rebrand the user-facing Marketplace experience as TaskGate while preserving the `makaseru-mcp` installation ID, tool prefix, settings, and MCP resources.
- Add a real-time TaskGate Delegation Board, local qualification leaderboard, Problems diagnostics, and bounded retry feedback for command-gate failures.

## 0.3.6

- Register one routed MCP server for multi-root VS Code workspaces so parent and child calls cannot select different task databases.
- Preserve per-workspace state isolation while allowing dispatch to select a workspace by path, unique label, or hash.

## 0.3.5

- Replace the Marketplace icon with the new Makaseru artwork.

## 0.3.4

- Shortened the status-bar text to icons and status counts.

## 0.3.3

- Refresh Marketplace badges after the retired Shields endpoint.

## 0.3.2

- Refresh the Marketplace README, Japanese guide, and release metadata.

## 0.3.1

- Align the Marketplace package, MCP provider, and server-advertised version.
- Refresh the Marketplace README and installation metadata.

## 0.3.0

- Added `makaseru.initAgentRules` for idempotent Copilot instruction and agent setup.
- Added `nextStepHint` guidance to the parent and child task lifecycle.
- Added optional implementation plan submission and parent approval before file edits.
- Added explicit virtual qualification suites, deterministic scoring, and local role-specific profiles.
- Preserved existing task tools and database records; qualification tasks remain separate from production board counts.
- Updated Marketplace descriptions, keywords, and quick-start guidance.

## 0.2.7

- Added secret-free MCP resources, workspace ground truth, and status counts.
- Moved long verification work outside the database lock and rejected stale task updates.
