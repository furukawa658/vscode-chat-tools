# Copilot Chat Power Pack (Tsugi · Eien · Ne · Makaseru · Shintoghi · Yubisashi · Chizu)

Seven focused extensions for daily **GitHub Copilot Chat**, **Copilot Agent**, structural review, boundary testing, and codebase impact analysis.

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
| Exact TypeScript and Zod boundaries | [Yubisashi](https://github.com/furukawa658/vscode-chat-tools/tree/main/extensions/yubisashi) | Reviews deterministic boundary matrices and copies focused Vitest scaffolds. |
| A reusable workflow from a completed task | [Waza](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.waza) | Compiles a selected workflow into an Agent Skill. |

[Japanese README](https://github.com/furukawa658/vscode-chat-tools/blob/main/extensions/pack/README.ja.md)

Source and bug reports: [GitHub](https://github.com/furukawa658/vscode-chat-tools). License: MIT.
