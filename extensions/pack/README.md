# Copilot Chat Power Pack (Tsugi, Eien, Ne, Makaseru & Shintoghi)

Five focused extensions for daily **GitHub Copilot Chat** and **Copilot Agent** workflows, from context handoff and task delegation to structural code-outlier detection.

## Why install the Pack?

Each extension owns one failure point in the agent workflow without duplicating the others.

| Stage | Extension | What it solves | Key safeguard |
| :--- | :--- | :--- | :--- |
| **1. During coding** | **Tsugi** | Shows live context usage and hands off or splits long chats. | Uses zero extra model tokens and never auto-sends prompts. |
| **2. Across sessions** | **Ne** | Detects repeated corrections and proposes reusable project rules. | Review window and one-click rollback. |
| **3. Overnight / AFK** | **Eien** | Resumes stalled chats and enforces a strict credit budget. | Stops at the cap and saves rollback-ready Git checkpoints off-branch. |
| **4. Delegation** | **Makaseru MCP** | Gives an agent one bounded task and verifies evidence before completion. | Scope, commands, secrets, and file state stay explicit. |
| **5. Structural review** | **Shintoghi** | Flags source files that drift away from neighboring project patterns. | Runs locally and reports an outlier, not a correctness proof. |

## Built for control and safety

- **Independent and modular:** Each tool works standalone. Disable or configure any of the five anytime.
- **Local-first and transparent:** No external servers or telemetry. All session scanning runs locally in VS Code.
- **Reversible by design:** Git checkpoints (`refs/eien/checkpoint`), rule rollbacks, and draft-only handoff prompts keep you in full control.

## Related tools

| When you need... | Extension | Role |
| --- | --- | --- |
| Long-term recall across chats | [Kioku](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.kioku-search) | Saves and searches lessons from earlier tasks. |
| Structured test and build diagnostics | [Zuma MCP](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.inazuma-pwsh) | Returns concise failures from supported development tools. |
| A reusable workflow from a completed task | [Waza](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.waza) | Compiles a selected workflow into an Agent Skill. |

[Japanese README](https://github.com/furukawa658/vscode-chat-tools/blob/main/extensions/pack/README.ja.md)

Source and bug reports: [GitHub](https://github.com/furukawa658/vscode-chat-tools). License: MIT.
