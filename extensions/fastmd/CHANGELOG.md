# Changelog

## 1.2.0

- Added copy, cut, and paste for selected Markdown blocks through the command bar and standard keyboard shortcuts.
- Preserved front matter at the document start when pasting blocks.
- Moved block selection controls into the outer gutter to keep document content unobstructed.

## 1.1.0

- Added Last Saved and Session baselines for block-level edit history.
- Added an amber edit-history gutter with before/after Markdown and per-block revert.
- Kept Session history visible when VS Code Auto Save is enabled and added explicit baseline reset.
- Added Rust/WASM classification for modified, added, moved, and normalization-only blocks.
- Bounded session diff memory use for large documents.

## 1.0.2

- Fixed Bold, Italic, and inline-code toolbar actions reverting after synchronization.
- Preserved new empty blocks and list items as local drafts until text is entered.
- Prevented newer edits from being overwritten while an earlier update is saving.
- Added an explicit conflict choice when external document changes arrive during local edits.
- Prevented Front Matter from being moved, duplicated, or created away from the document start.

## 1.0.1

- Fixed Marketplace README images by using absolute raw HTTPS URLs.

## 1.0.0

- Added persistent selection actions for moving, duplicating, deleting, and converting one or more Markdown blocks.
- Added normal, range, and non-adjacent block selection with mouse and keyboard workflows.
- Replaced hover-only block controls with an always discoverable selected-block command bar.
- Added `Alt+Up/Down`, `Ctrl/Cmd+Shift+D`, and `Escape` shortcuts for selected blocks.
- Added illustrated Marketplace guidance for the selected-block workflow.
