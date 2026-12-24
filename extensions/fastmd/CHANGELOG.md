# Changelog

## 1.4.0

- Added Japanese print typography for A4 PDF output, including strict line breaks, Japanese and Latin spacing, balanced heading spacing, page numbers, and readable body metrics.
- Improved pagination for long tables, code blocks, images, and Mermaid diagrams while preserving 16:9 slide export.
- Updated direct PDF and print-fallback styling so normal and fallback export use the same document layout.

## 1.3.1

- Added multi-format clipboard copy for selected blocks, preserving Markdown and formatted HTML with embedded local images.
- Added direct PNG export for the current 16:9 slide through the system Edge or Chrome browser.

## 1.3.0

- Added self-contained HTML and direct PDF export for documents and slide presentations.
- Added Mermaid PNG clipboard copy and PNG/SVG file export from the diagram viewer.
- Added local image inlining and temporary browser cleanup for PDF generation.
- Improved large-document responsiveness with block rendering isolation, lazy Mermaid rendering, targeted block updates, and prefix/suffix-trimmed session diffs.
- Updated the interactive UI to an orange accent while preserving semantic status colors.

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
