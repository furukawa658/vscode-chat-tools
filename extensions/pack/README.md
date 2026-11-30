# Copilot Chat Power Pack (Tsugi · Eien · Ne · Makaseru · Shintoghi · Yubisashi)

Six focused extensions for daily **GitHub Copilot Chat**, **Copilot Agent**, and TypeScript boundary-testing workflows, from live context tracking to verified task handoff, structural code-outlier detection, and exact boundary inspection.

## Why install the Pack?

Each extension owns one failure point in the agent workflow without duplicating the others.

| Stage | Extension | What it solves | Key safeguard |
| :--- | :--- | :--- | :--- |
| **1. During coding** | **Tsugi** | Shows live context window and token usage in the status bar and hands off or splits bloated chats in one click. | Uses **zero extra model tokens** for handoffs; never auto-sends prompts. |
| **2. Across sessions** | **Ne** | Detects corrections you keep repeating and turns them into `.github/copilot-instructions.md` or global rules. | **5-second review window** with root-cause explanation and one-click undo. |
| **3. Overnight / AFK** | **Eien** | Resumes stalled Copilot chats overnight and enforces a strict AI credit budget circuit breaker. | Stops immediately at your credit cap; saves rollback-ready **Git checkpoints** off-branch. |
| **4. Delegated work** | **Makaseru MCP** | Gives lightweight agents bounded tasks and verifies scope, evidence, and objective completion. | Pauses for parent decisions and keeps completion tied to objective checks. |
| **5. Structural review** | **Shintoghi** | Flags source files that drift away from neighboring project patterns. | Runs locally and reports an outlier, not a correctness proof. |
| **6. Boundary testing** | **Yubisashi** | Extracts exact TypeScript and Zod boundaries and offers focused Vitest scaffolds. | Uses the TypeScript AST locally; unsupported values are skipped instead of guessed. |

## Built for control and safety

- **Independent and modular:** Each tool works standalone. Disable or configure any of the five anytime.
- **Local-first and transparent:** No external servers or telemetry. All session scanning runs locally in VS Code.
- **Reversible by design:** Git checkpoints (`refs/eien/checkpoint`), rule rollbacks, and draft-only handoff prompts keep you in full control.

## Related tools

| When you need... | Extension | Role |
| --- | --- | --- |
| Long-term recall across chats | [Kioku](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.kioku-search) | Saves and searches lessons from earlier tasks. |
| Structured test and build diagnostics | [Zuma MCP](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.inazuma-pwsh) | Returns concise failures from supported development tools. |
| Exact TypeScript and Zod boundaries | [Yubisashi](https://github.com/furukawa658/vscode-chat-tools/tree/main/extensions/yubisashi) | Reviews deterministic boundary matrices and copies focused Vitest scaffolds. |
| A reusable workflow from a completed task | [Waza](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.waza) | Compiles a selected workflow into an Agent Skill. |

[Japanese README](https://github.com/furukawa658/vscode-chat-tools/blob/main/extensions/pack/README.ja.md)

Source and bug reports: [GitHub](https://github.com/furukawa658/vscode-chat-tools). License: MIT.
