[![Marketplace](https://vsmarketplacebadges.dev/version/ShunsukeF.vscode-chat-tools-pack.svg)](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.vscode-chat-tools-pack) [![Installs](https://vsmarketplacebadges.dev/installs/ShunsukeF.vscode-chat-tools-pack.svg)](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.vscode-chat-tools-pack) [![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://github.com/furukawa658/vscode-chat-tools/blob/main/LICENSE)

![Copilot Chat Power Pack feature overview](https://raw.githubusercontent.com/furukawa658/vscode-chat-tools/main/extensions/pack/media/readme/vscode-chat-tools-pack-demo.gif)

Copilot Chat Power Pack installs the workflow extensions as one coordinated toolset.

# Copilot Chat Power Pack

For Copilot Chat users who want the coordinated workflow extensions installed together. The pack installs nine extensions for context handoff, overnight monitoring, reusable rules, delegation, testing, navigation, Japanese business-writing diagnostics, and skill compilation.

[日本語版](https://github.com/furukawa658/vscode-chat-tools/blob/main/extensions/pack/README.ja.md)


## Quick start

1. Install with `ext install ShunsukeF.vscode-chat-tools-pack` and reload VS Code if prompted.
2. Open a trusted workspace and select `CHAT LIFECYCLE` in the status bar or run `Copilot Tools: Open Chat Lifecycle`.
3. Choose Tsugi to hand off a chat, NightCap to continue unattended work, or Ne to turn repeated guidance into reusable rules.

## Requirements, privacy, and support

- Requires VS Code 1.105.0 or later.
- The pack provides one launcher that delegates to Tsugi, NightCap, and Ne. Each bundled extension keeps its own requirements and configuration.
- The launcher itself does not read chats or files and does not send input externally. Privacy behavior belongs to each included extension and is documented on its Marketplace page.
- [Support and bug reports](https://github.com/furukawa658/vscode-chat-tools/issues). License: MIT.

Keep Copilot work moving: preserve context, resume stalled tasks, automate workflows, validate code, test boundaries, and turn repeatable work into reusable agent skills.

## Included extensions

| Extension | Role | What it solves | Key safeguard |
| :--- | :--- | :--- | :--- |
| **Tsugi** | Context handoff | Shows live context usage and carries work into a fresh chat. | Handoff prompts remain unsent for review; split analysis asks before model use. |
| **Ne** | Reusable rules | Turns repeated corrections into reviewed Copilot instructions. | Includes review and rollback. |
| **NightCap (formerly Eien)** | Overnight control | Resumes stalled chats and enforces an AI credit limit. | Keeps rollback-ready Git checkpoints. |
| **TaskGate** | Bounded delegation | Gives an agent a scoped task and verifies completion evidence. | Pauses for parent decisions. |
| [**Agent Guardians**](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.shintoghi) | Agent safety guardrails | Blocks secret-file reads, destructive commands, and repeated failures while providing five local MCP Guards. | Hooks require explicit opt-in; reports contain aggregate counts only. |
| **Yubisashi** | Boundary testing | Extracts exact TypeScript and Zod boundaries and focused Vitest scaffolds. | Skips unsupported values instead of guessing. |
| **RepoMap MCP** | Codebase navigation | Returns maps, symbol ranges, dependencies, types, callers, token-saving estimates, and guarded change previews. | Edits are disabled by default and roll back on new errors. |
| **JA Biz Lint** | Japanese business writing | Shows local readability diagnostics and provides an MCP repair report for agents. | Treats scores as guidance, not proof of authorship. |
| **Waza** | Workflow reuse | Compiles selected evidence and Git changes into a validated Agent Skill. | Shows a preview and validates scripts before saving. |

## Built for control

- Each extension works independently and can be configured or disabled separately.
- TaskGate and Chizu expose their workflows through local MCP servers.
- Session scanning, workspace maps, references, rules, task state, and change previews stay in the local VS Code environment.
- Destructive or broad actions remain explicit and reviewable.

## Related tools

| When you need... | Extension | Role |
| :--- | :--- | :--- |
| Long-term recall across chats | [Kioku](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.kioku-search) | Saves and searches lessons from earlier tasks. |
| Stop secret leaks and repeated agent failures | [Agent Guardians](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.shintoghi) | Denies protected reads and destructive operations before the agent continues. |
| Structured test and build diagnostics | [Zuma MCP](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.shintoghi) | Returns concise failures from supported development tools. |
| Exact TypeScript and Zod boundaries | [Yubisashi](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.yubisashi) | Reviews deterministic boundary matrices and copies focused Vitest scaffolds. |

[Japanese README](https://github.com/furukawa658/vscode-chat-tools/blob/main/extensions/pack/README.ja.md)

Source and bug reports: [GitHub](https://github.com/furukawa658/vscode-chat-tools). License: MIT.

## Feedback and support

- [Rate or review this extension](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.vscode-chat-tools-pack&ssr=false#review-details)
- [Report a problem](https://github.com/furukawa658/vscode-chat-tools/issues)
- [Star the repository](https://github.com/furukawa658/vscode-chat-tools)
