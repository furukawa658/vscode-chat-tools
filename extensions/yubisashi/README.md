# Yubisashi - Point at the Boundary

Boundary bugs are easy to miss because the implementation looks plausible: `<` instead of `<=`, a Zod `.max(50)` with no `51` case, or a normal value tested three different ways. Yubisashi marks exact TypeScript and Zod boundaries and shows the deterministic values worth testing.

Named after **Yubisashi Kakunin** (pointing and calling), the Japanese safety practice of explicitly pointing at an important value before acting, Yubisashi favors a small, reviewed boundary matrix over a large volume of guessed tests.

[Japanese README](https://github.com/furukawa658/vscode-chat-tools/blob/main/extensions/yubisashi/README.ja.md)

## What it does

- Extracts `N - 1`, `N`, and `N + 1` from numeric TypeScript comparisons such as `<`, `<=`, `>`, `>=`, `==`, and `===`.
- Extracts boundaries from Zod `.min()`, `.max()`, `.gt()`, `.gte()`, `.lt()`, `.lte()`, `.length()`, `.positive()`, `.negative()`, `.nonnegative()`, and `.nonpositive()` calls.
- Shows an inline information diagnostic for every detected boundary.
- Shows the candidate matrix, expected validity, and extraction reason on hover.
- Copies a focused Vitest `it.each` scaffold from the Quick Fix menu. The scaffold intentionally leaves the call into the system under test for the developer to fill in.

## How to use

1. Install Yubisashi and open a TypeScript or TSX file.
2. Add or inspect a numeric comparison or Zod numeric/length rule.
3. Hover the highlighted expression to review the boundary matrix.
4. Select **Yubisashi: Copy Vitest boundary scaffold** from the Quick Fix menu.
5. Paste the scaffold into the relevant test file, complete the real system call, and assert the expected behavior.

## Deterministic by design

Yubisashi does not ask an LLM to guess boundary values. It uses the TypeScript AST and the numeric literal in the expression. Unsupported expressions are skipped instead of being invented.

The initial release works locally in the active TypeScript document. It does not send code outside VS Code and does not require network access.

## Scope of 0.1

- TypeScript and TSX source documents
- Numeric comparison literals and common Zod calls
- Vitest scaffold generation through the clipboard
- No automatic edits to production or test code
- No OpenAPI, C#, EF Core, SQL DDL, or cross-layer contract checks yet
- No MCP server, mutation testing, test pruning, or automatic test deletion

## Commands and settings

| Command or setting | Details |
| --- | --- |
| `Yubisashi: Scan Boundary Values` | Refresh the active TypeScript document and report the detected boundary count. |
| Quick Fix: Copy Vitest boundary scaffold | Copy the selected boundary matrix as an `it.each` scaffold. |
| `yubisashi.enabled` | Enable or disable analysis. Defaults to `true`. |

## Part of the developer suite

Yubisashi is designed to work alongside [Tsugi](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.tsugi), [Eien](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.eien), [Ne](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.ne-memory), and [Makaseru](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.makaseru-mcp).

Bugs and requests: [GitHub Issues](https://github.com/furukawa658/vscode-chat-tools/issues). License: MIT.
