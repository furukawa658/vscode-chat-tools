# Copilot Chat Power Pack

[Install from the VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.vscode-chat-tools-pack) · [Source and issues](https://github.com/furukawa658/vscode-chat-tools/issues)

## Quick start

```text
ext install ShunsukeF.vscode-chat-tools-pack
```

1. Install the extension and reload VS Code if prompted.
2. Open a workspace and complete any VS Code trust or tool-approval prompt shown for this extension.
3. Open the extension's view or command from the Command Palette.

Use the extension pack when you want all eight Copilot Chat workflow extensions installed together.

## Requirements and support

- VS Code 1.105.0 or later
- Bugs and requests: [GitHub Issues](https://github.com/furukawa658/vscode-chat-tools/issues)

Keep Copilot work moving: preserve context, resume stalled tasks, automate workflows, validate code, test boundaries, and turn repeatable work into reusable agent skills.

## Included extensions

| Extension | Role | What it solves | Key safeguard |
| :--- | :--- | :--- | :--- |
| **Tsugi** | Context handoff | Shows live context usage and carries work into a fresh chat. | Uses no extra model tokens and never auto-sends prompts. |
| **Ne** | Reusable rules | Turns repeated corrections into reviewed Copilot instructions. | Includes review and rollback. |
| **Eien** | Overnight control | Resumes stalled chats and enforces an AI credit limit. | Keeps rollback-ready Git checkpoints. |
| **Makaseru MCP** | Bounded delegation | Gives an agent a scoped task and verifies completion evidence. | Pauses for parent decisions. |
| **Shintoghi** | Structural review | Flags source files that drift away from neighboring project patterns. | Reports an outlier, not a correctness proof. |
| **Yubisashi** | Boundary testing | Extracts exact TypeScript and Zod boundaries and focused Vitest scaffolds. | Skips unsupported values instead of guessing. |
| **Chizu MCP** | Codebase navigation | Returns maps, symbol ranges, dependencies, types, callers, and guarded change previews. | Edits are disabled by default and roll back on new errors. |
| **Waza** | Workflow reuse | Compiles selected evidence and Git changes into a validated Agent Skill. | Shows a preview and validates scripts before saving. |

## Built for control

- Each extension works independently and can be configured or disabled separately.
- Makaseru and Chizu expose their workflows through local MCP servers.
- Session scanning, workspace maps, references, rules, task state, and change previews stay in the local VS Code environment.
- Destructive or broad actions remain explicit and reviewable.

## Related tools

| When you need... | Extension | Role |
| :--- | :--- | :--- |
| Long-term recall across chats | [Kioku](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.kioku-search) | Saves and searches lessons from earlier tasks. |
| Structured test and build diagnostics | [Zuma MCP](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.inazuma-pwsh) | Returns concise failures from supported development tools. |
| Exact TypeScript and Zod boundaries | [Yubisashi](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.yubisashi) | Reviews deterministic boundary matrices and copies focused Vitest scaffolds. |

[Japanese README](https://github.com/furukawa658/vscode-chat-tools/blob/main/extensions/pack/README.ja.md)

Source and bug reports: [GitHub](https://github.com/furukawa658/vscode-chat-tools). License: MIT.
