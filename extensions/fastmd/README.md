[![Marketplace](https://vsmarketplacebadges.dev/version/ShunsukeF.fastmd.svg)](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.fastmd) [![Installs](https://vsmarketplacebadges.dev/installs/ShunsukeF.fastmd.svg)](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.fastmd) [![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://github.com/furukawa658/vscode-chat-tools/blob/main/LICENSE)

![Fastmd - Fast Visual Markdown Editor feature overview](https://raw.githubusercontent.com/furukawa658/vscode-chat-tools/main/extensions/fastmd/media/readme/fastmd-demo.gif)

Edit Markdown visually, review Git changes block by block, and export print-ready Japanese A4 PDFs without leaving VS Code.

# Fastmd: visual Markdown editor in VS Code

A human-first editor for selecting, transforming, moving, and duplicating Markdown structure without replacing normal files. Fastmd edits the active `.md` document and writes Markdown back to the same VS Code document.

PDF export now applies Japanese typography rules, including strict line breaks, Japanese/Latin spacing, balanced headings, page numbers, and repeated table headers. Markdown remains the source of truth.

![Fastmd selected-block command bar](https://raw.githubusercontent.com/furukawa658/vscode-chat-tools/main/extensions/fastmd/media/readme/selection-command-bar.png)

Work on selected blocks from one command bar at the bottom. Select one block normally, a range with `Shift+click`, or non-adjacent blocks with `Ctrl/Cmd+click`.

[日本語版](https://github.com/furukawa658/vscode-chat-tools/blob/main/extensions/fastmd/README.ja.md)

## Quick start

1. Install with `ext install ShunsukeF.fastmd` and reload VS Code if prompted.
2. Open a `.md` file in a trusted workspace.
3. Run **Fastmd: Open Markdown Visually**; use **Fastmd: Open Markdown Source** to return to source editing.
4. Use **Export** for a self-contained HTML file, Japanese typeset PDF, or current-slide PNG. Open the Mermaid diagram viewer to copy or save PNG/SVG images.

## Requirements, privacy, and support

- Requires VS Code 1.105.0 or later. The extension is UI-hosted and does not support untrusted workspaces.
- Commands: **Fastmd: Open Markdown Visually** and **Fastmd: Open Markdown Source**. It contributes no settings.
- Markdown is parsed and serialized locally through the bundled WebAssembly core. Fastmd does not call a remote service by default. The optional **Convert to Mermaid** action sends the selected image to the language model already configured in VS Code, only after the user explicitly requests conversion.
- HTML, PDF, and Mermaid image export run locally. Direct PDF export uses an installed Edge or Chrome binary; when none is available, Fastmd falls back to the print dialog.
- Mermaid runs in a restricted Webview. The first visual edit may normalize equivalent Markdown, and unsupported syntax may not have a dedicated visual control. The Custom Webview also has a higher first-open cost than VS Code's built-in text editor.
- [Support and bug reports](https://github.com/furukawa658/vscode-chat-tools/issues). License: MIT.

Edit Markdown visually with blocks, tables, code, and live Mermaid while keeping a normal `.md` file.

Fastmd gives you a visual editor inside VS Code without replacing plain Markdown, breaking your Git workflow, or locking you out of source editing.

## Start in one command

1. Open any `.md` file in VS Code.
2. Run `Fastmd: Open Markdown Visually` from the Command Palette.
3. Edit visually, save normally, and keep the result as Markdown.

Need exact source control? Run `Fastmd: Open Markdown Source` to return to the normal VS Code text editor at any time. No account, cloud workspace, or document conversion is required.

## Why install Fastmd

### Visual editing that stays fast

- **Operate on blocks together**: transform, move, duplicate, and delete selections from one persistent command bar
- **Move Markdown blocks through the clipboard**: copy, cut, and paste one or many selected blocks as normal Markdown with `Ctrl/Cmd+C`, `Ctrl/Cmd+X`, and `Ctrl/Cmd+V`; selected-block copy also includes formatted HTML for compatible rich-text destinations
- **Select while you write**: use normal click, `Shift+click`, and `Ctrl/Cmd+click` for different selection patterns
- **Change structure from the keyboard**: move with `Alt+Up/Down`, duplicate with `Ctrl/Cmd+Shift+D`, and clear with `Escape`
- **Block editing**: work with headings, paragraphs, lists, quotes, dividers, and YAML front matter
- **Inline formatting**: edit bold, italic, strikethrough, and inline code directly
- **Tables without syntax wrestling**: add or remove rows and columns, adjust alignment, and switch between Fit and Scroll layouts
- **Resizable table columns**: drag adjacent column boundaries or double-click a boundary to reset widths without changing Markdown
- **Document zoom**: use `Ctrl/Cmd+Plus`, `Minus`, `0`, or `Ctrl/Cmd+mouse wheel` to scale document content without zooming VS Code
- **Fast insertion**: type `/h1`, `/code`, `/table`, or `/mermaid` in an empty paragraph and select a block command
- **Smart table paste**: paste HTML tables or tab-separated spreadsheet data as editable Markdown tables
- **Local image paste**: paste PNG, JPEG, WebP, or GIF images into an `assets` folder and preview the relative Markdown image in place
- **Code-friendly blocks**: preserve language labels and natural Tab indentation
- **Find in document**: search with `Ctrl/Cmd+F` and move through highlighted matches
- **Long document navigation**: fold heading sections, focus the active section, and jump through the live outline minimap
- **Review external edits in place**: accept or undo blocks changed by AI tools or another editor without leaving Fastmd
- **Track edits before and after save**: highlight blocks changed since the last save or since the document opened, inspect before/after Markdown, and revert one block at a time
- **Keep history visible with Auto Save**: switch to Session baseline automatically when VS Code Auto Save is enabled, then reset the baseline when a review point is complete
- **Separate normalization from real edits**: mark first-edit formatting changes independently from substantive content changes
- **Block-level Git review**: inspect a changed-block gutter and revert its current HEAD diff range without running a Git command
- **Inline local code peek**: Alt+click a relative code link, including `#L10-L25`, to preview the lines and diagnostics beside the paragraph
- **Slide presentation**: use `---` and H2 headings as slide boundaries, then navigate with arrow keys or the on-screen controls
- **Portable document export**: save a self-contained HTML file with embedded local images and Mermaid SVG, or generate an A4 PDF, 16:9 slide PDF, or current-slide PNG without browser headers and footers
- **Mermaid image export**: copy a 2x PNG to the clipboard or save PNG/SVG files from the diagram viewer
- **Live Mermaid diagrams**: edit source and preview together, then use Auto-Fit for long labels and wide diagrams
- **Optional image-to-Mermaid conversion**: when a multimodal VS Code language model is available, explicitly convert a pasted diagram image
- **Fast reordering**: select several blocks and move the group with one action

### Built for real Markdown and Git workflows

- **Always Markdown**: VS Code's `TextDocument` remains the source of truth
- **Native VS Code integration**: save, Undo, Redo, and dirty-state tracking stay connected
- **Rust + WebAssembly core**: parse and serialize Markdown locally in a compact runtime
- **Local-first by default**: document editing and export stay on the machine; the optional image conversion action uses the VS Code language model only when requested
- **Large-document rendering**: off-screen blocks defer painting and off-screen Mermaid previews render only near the viewport
- **Targeted updates**: ordinary typing sends only the changed blocks and replaces the smallest changed text range

Use Fastmd for READMEs, technical documentation, design notes, release notes, meeting records, and developer guides.

## Editing model and round-trip behavior

Fastmd parses supported Markdown into a visual editing model and serializes canonical Markdown back to the same `TextDocument`.

- **First-edit normalization**: the first visual edit may normalize blank-line spacing or equivalent Markdown syntax. Fastmd tracks normalization-only blocks separately from substantive edits.
- **Saved and session baselines**: compare the current document with the last disk save or with the text present when the Fastmd tab opened. Click an edit-history gutter to inspect both versions and restore one block through a standard `WorkspaceEdit`.
- **Auto Save fallback**: when VS Code `files.autoSave` is enabled, Fastmd starts in Session mode so edit highlights remain visible after automatic saves. Reset Session baseline to start a new review checkpoint.
- **Unsupported syntax**: syntax without a dedicated visual control remains available as paragraph text rather than being silently dropped
- **Source access**: switch to `Fastmd: Open Markdown Source` whenever exact source editing is more appropriate

Review the Git diff after the first visual edit when formatting stability matters.

## Document appearance

Fastmd uses a white background and compact line height by default. Set document-specific colors and spacing in YAML front matter when needed:

```yaml
---
fastmd:
  background: "#ffffff"
  foreground: "#1f2328"
  line-height: 1.35
  zoom: 1.15
mermaid:
  theme: forest
  themeVariables:
    primaryColor: "#fde68a"
    lineColor: "#92400e"
---
```

Fastmd applies the document background to code, table, front matter, search, and Mermaid preview surfaces. Mermaid directives inside an individual diagram take precedence over the document-level Mermaid defaults.

`fastmd.zoom` accepts values from `0.5` to `2.5`. When it is omitted, Fastmd remembers the last zoom level in VS Code workspace state. Table Fit/Scroll mode and column ratios are also stored in workspace state and never modify the Markdown file. Adding or removing table columns resets saved ratios to equal widths.

## Export

Open the **Export** menu in the Fastmd toolbar. **Self-contained HTML** embeds local images and rendered Mermaid diagrams so the output opens without Fastmd. **PDF** produces an A4 document with Japanese print typography, readable 10.5pt body text, page numbers, punctuation-aware line breaks, Japanese/Latin spacing, and repeated table headers. Long tables and code can continue across pages while images and Mermaid diagrams remain intact.

In slide mode, Fastmd keeps horizontal 16:9 page boundaries and **Current slide PNG** saves the active slide as a 1600x900 image. Both direct export and the browser print fallback use the same print rules.

Selected-block copy writes both Markdown and formatted HTML to the clipboard, with local images inlined for compatible destinations. Open a Mermaid diagram viewer to **Copy PNG**, **Save PNG**, or **Save SVG**. PNG output is rendered at 2x resolution when the canvas size permits. Direct PDF and slide PNG export use an installed system Edge or Chrome binary. Fastmd does not bundle a browser.

## Performance example

Measured on 2026-12-02 with VS Code 1.148.0 on Windows 11 and an Intel Core Ultra 5 235U. Each sample starts a fresh VS Code profile and opens the same 12,289-byte Markdown document with 200 paragraph blocks. After the editor is ready, the benchmark replaces paragraph 101 and waits until the identical resulting Markdown bytes are saved to disk. Three interleaved samples were measured for each editor.

![Fastmd paragraph edit and first-ready benchmark](https://raw.githubusercontent.com/furukawa658/vscode-chat-tools/main/extensions/fastmd/media/fastmd-benchmark.gif)

The benchmark verifies the final file bytes, so the measured time covers input handling, document synchronization, serialization, and save completion rather than only a UI animation.

| Editor | Ready for first edit | Replace one paragraph and save | Close and reopen |
| --- | ---: | ---: | ---: |
| VS Code built-in text editor | 99.8 ms | 1063.6 ms | 81.8 ms |
| Fastmd visual editor | 1283.3 ms | 339.6 ms | 148.0 ms |

In this automated paragraph-replacement scenario, Fastmd completed the edit and disk save in 31.9% of the time taken by the built-in Text Editor. This does not mean every editing task is faster. The benchmark does not measure human navigation, selection, typing, correction, table restructuring, or cognitive effort.

Fastmd pays the cost of creating a Custom Webview before the first edit, so the built-in Text Editor reaches an editable state 12.86x faster. Fastmd's internal median work was 3.2 ms for Rust/WASM parsing and 3.5 ms for the first editable DOM. On reopen, cached parsing took 0 ms and the visual editor reopened in 148.0 ms. Hidden Fastmd tabs retain their Webview context.

Reproduce the benchmark and rebuild its animated result from the repository root:

```sh
node tests/fastmd-benchmark.cjs
python scripts/generate-fastmd-benchmark-gif.py --default-ready 99.7825 --fastmd-ready 1283.3049 --default-edit 1063.6362 --fastmd-edit 339.5519 --output extensions/fastmd/media/fastmd-benchmark.gif
```

## Privacy and security

- **Local document processing by default**: editing, HTML/PDF generation, and PNG/SVG export stay local; only an explicitly requested image-to-Mermaid action uses the selected VS Code language model
- **Strict Mermaid sandboxing**: Mermaid runs in `strict` mode inside a Webview governed by a restrictive Content Security Policy
- **Temporary PDF files are removed**: direct PDF export uses a temporary HTML/profile directory and removes it after the browser exits

## Build from source

```sh
bun install --frozen-lockfile
rustup target add wasm32-unknown-unknown
bun run build
cargo test --manifest-path extensions/fastmd/rust-core/Cargo.toml
bun test tests/fastmd.test.ts
```

## License

MIT

## Feedback and support

- [Rate or review this extension](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.fastmd&ssr=false#review-details)
- [Report a problem](https://github.com/furukawa658/vscode-chat-tools/issues)
- [Star the repository](https://github.com/furukawa658/vscode-chat-tools)
