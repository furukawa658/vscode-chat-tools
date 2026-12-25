[![Marketplace](https://vsmarketplacebadges.dev/version/ShunsukeF.block-move.svg)](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.block-move) [![Installs](https://vsmarketplacebadges.dev/installs/ShunsukeF.block-move.svg)](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.block-move) [![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://github.com/furukawa658/vscode-chat-tools/blob/main/LICENSE)

![Block Move - YAML/JSONC Structural Mover feature overview](https://raw.githubusercontent.com/furukawa658/vscode-chat-tools/main/extensions/block-move/media/readme/block-move-demo.gif)

Block Move reorders the selected structure while preserving attached comments and formatting.

# Block Move: structural YAML and JSONC reordering

For developers who reorder YAML sequence items or JSON/JSONC array elements while preserving their attached text. Block Move moves the parsed structural block in the normal editor instead of changing individual lines manually.

[日本語版](https://github.com/furukawa658/vscode-chat-tools/blob/main/extensions/block-move/README.ja.md)


## Quick start

1. Install with `ext install ShunsukeF.block-move` and reload VS Code if prompted.
2. Open JSON, JSONC, YAML, or YML in the normal text editor or structural editor.
3. To use the structural editor, choose the Block Move editor action, the Explorer context menu, or **Reopen Editor With... > Block Move**.
4. Select an item and press `Alt+Up` or `Alt+Down`. The structural editor also supports direct source editing.
5. Choose **Open Source** to return to VS Code's normal text editor.

The structural editor provides a movable outline on the left and an editable source pane on the right. It supports document save, syntax feedback, Undo/Redo, and external document updates. Invalid intermediate text remains editable while structural operations pause until parsing succeeds.

## Requirements, privacy, and support

- Requires VS Code 1.105.0 or later, is UI-hosted, and does not support untrusted workspaces.
- Commands and default shortcuts: move up/down with `Alt+Up` and `Alt+Down`. It contributes no settings.
- Parsing and edits run locally. If the cursor is outside a supported structural block, VS Code's standard line-move command remains the fallback.
- Invalid input is not changed; unsupported structures and formatting remain normal source text for manual editing.
- [Support and bug reports](https://github.com/furukawa658/vscode-chat-tools/issues). License: MIT.

Move YAML sequence items and JSON/JSONC array blocks directly in the normal VS Code text editor. Comments and formatting stay attached to the text they describe, and the result remains a normal file with standard Undo and Git diff behavior.

## Use it

1. Place the cursor inside a YAML sequence item or JSON/JSONC array element.
2. Press `Alt+Up` or `Alt+Down`.
3. Keep pressing to move the same structural block through its siblings.

The same operations are available from the Command Palette and editor context menu as `Block Move: Move Structural Block Up` and `Block Move: Move Structural Block Down`.

When the cursor is not inside a supported structural block, Block Move falls back to VS Code's standard line move behavior.

## What stays safe

- YAML leading comments and inline comments move with their attached item when no blank line separates them.
- Blank-line-separated section comments remain at the original slot.
- Blank lines, indentation, quotes, line endings, and unrelated document text remain unchanged.
- JSON and JSONC commas are reassigned to the destination slots.
- Invalid input is never changed. The extension parses the result again before applying an edit.
- The smallest changed text range is applied as one Workspace Edit, so one Undo restores the previous order.

## Supported scope

Block Move 0.1 targets array-like structures in text documents:

- YAML sequence items
- JSON array elements
- JSONC array elements

The editor remains the primary interface. Block Move does not open a Webview or convert the file into a different document model.

## Privacy

All parsing and editing happen locally inside VS Code. No document content is sent to a remote service.

## Build from source

```sh
bun install --frozen-lockfile
bun run build
bun test tests/block-move.test.ts
```

## License

MIT

## Feedback and support

- [Rate or review this extension](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.block-move&ssr=false#review-details)
- [Report a problem](https://github.com/furukawa658/vscode-chat-tools/issues)
- [Star the repository](https://github.com/furukawa658/vscode-chat-tools)
