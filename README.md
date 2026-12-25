[![Marketplace](https://vsmarketplacebadges.dev/version/ShunsukeF.vscode-chat-tools-pack.svg)](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.vscode-chat-tools-pack) [![Installs](https://vsmarketplacebadges.dev/installs/ShunsukeF.vscode-chat-tools-pack.svg)](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.vscode-chat-tools-pack) [![License](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

# vscode-chat-tools

Keep Copilot Chat moving: before context runs out, when a task stalls overnight, after repeated corrections, while checking exact test boundaries, and when generated code or impact crosses project boundaries.

Tsugi, NightCap, Ne, TaskGate, Agent Guardians, Yubisashi, Shitatame, Chizu, JA Biz Lint, and Waza provide focused Copilot Chat workflows. Fastmd, Block Move, Mempressor, Editor Pack, and Copilot Chat Power Pack provide additional editor and productivity tools. Install extensions separately or get the coordinated Copilot Chat set from [the Pack](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.vscode-chat-tools-pack).

Japanese: [README.ja.md](README.ja.md)

| Extension | When it helps |
| --- | --- |
| [Tsugi](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.tsugi) | A long chat is getting fuzzy or slow: see context usage and continue in a fresh chat |
| [NightCap (formerly Eien)](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.eien) | Leave an overnight task with a strict AI credit circuit breaker: cancel at the entered run budget, resume stalls, and keep rollback-ready checkpoints |
| [Ne](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.ne-memory) | You keep repeating the same correction: review and save it as a reusable rule |
| TaskGate | Delegate one bounded task to a lightweight agent, pause for a parent decision, and verify completion against scope, evidence, and file state |
| [Agent Guardians](extensions/shintoghi/README.md) | Install one extension for Secret, Code, Boundary, Context, Reasoning, Decision, and Issue Readiness Guards; the existing `ShunsukeF.shintoghi` Marketplace ID is preserved |
| [Yubisashi](extensions/yubisashi/README.md) | You need exact TypeScript and Zod boundaries without generating guessed or duplicated tests |
| Shitatame | Keep basic-design documents synchronized with C#, TypeScript Zod, and SQL DDL changes |
| [RepoMap MCP](extensions/chizu/README.md) | Give the agent a compact workspace map, bounded symbol reads, token-saving estimates, and guarded impact-aware changes |
| [JA Biz Lint](extensions/ja-biz-lint/README.md) | Show local Japanese business-writing diagnostics and return repair guidance to VS Code or an MCP client |
| [Waza](extensions/waza/README.md) | Turn selected workflows and Git changes into reviewed, validated Agent Skills |
| [Fastmd](extensions/fastmd/README.md) | Edit Markdown visually with blocks, tables, code, and Mermaid while preserving a normal Markdown file |
| [Pack](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.vscode-chat-tools-pack) | Install the coordinated Copilot Chat workflow in one click |

## Development

- Build with `bun run build`; test with `bun test <absolute path to tests>`. Fastmd requires the `wasm32-unknown-unknown` Rust target.
- Publish by running the `publish` GitHub Actions workflow manually (needs the `VSCE_PAT` secret). A published version cannot be republished, so bump the version in each `package.json`.
- Tsugi, NightCap, and Ne read an unpublished chat save format. If it changes, fix `src/core/session.ts` and republish those extensions and the Pack.
- `scripts/make-images.ts` regenerates the overview images (requires Chrome).
- `scripts/make-demo-media.ts` regenerates the UI demo screenshots and videos (requires Chrome and Python OpenCV).
- `bun run build:zig` cross-compiles the resident Tsugi session scanner for Windows, Linux, and macOS. Local builds use the JavaScript fallback when Zig is unavailable; CI and Marketplace publishing require Zig 0.15.2.
