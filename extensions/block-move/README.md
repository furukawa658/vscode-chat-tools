# Block Move

[Install from the VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.block-move) · [Source and issues](https://github.com/furukawa658/vscode-chat-tools/issues)

## Quick start

```text
ext install ShunsukeF.block-move
```

1. Install the extension and reload VS Code if prompted.
2. Open a workspace and complete any VS Code trust or tool-approval prompt shown for this extension.
3. Open the Command Palette and run **Block Move: Move Structural Block Up**.


## Requirements and support

- VS Code 1.105.0 or later
- A trusted workspace; untrusted workspaces are not supported.
- Extension host preference: ui.
- Bugs and requests: [GitHub Issues](https://github.com/furukawa658/vscode-chat-tools/issues)

![Block Move](https://raw.githubusercontent.com/furukawa658/vscode-chat-tools/main/extensions/block-move/icon.png)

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
