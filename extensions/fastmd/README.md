# Fastmd

> Fast visual Markdown editing. Plain text stays boss.

## Benchmark: editing and persisting the same Markdown

Measured on 2026-12-02 with VS Code 1.148.0 on Windows 11 and an Intel Core Ultra 5 235U. Each sample starts a fresh VS Code profile and opens the same 12,289-byte Markdown document with 200 paragraph blocks. After the editor is ready, the benchmark replaces paragraph 101 and waits until the identical resulting Markdown bytes are saved to disk. Three interleaved samples were measured for each editor.

![Fastmd paragraph edit and first-ready benchmark](media/fastmd-benchmark.gif)

The input paths intentionally match each editor's model. VS Code's built-in Text Editor selects and types over a source line. Fastmd updates a visual block's `contenteditable`, dispatches the same input event used by normal editing, then serializes the document through its parser. The benchmark verifies the final file bytes, so the measured time covers the editor's input handling, document synchronization, and save completion, not merely a UI animation.

| Editor | Ready for first edit | Replace one paragraph and save | Close and reopen |
| --- | ---: | ---: | ---: |
| VS Code built-in text editor | 99.8 ms | 1063.6 ms | 81.8 ms |
| Fastmd visual editor | 1283.3 ms | 339.6 ms | 148.0 ms |

In this automated paragraph-replacement scenario, Fastmd completed the edit and disk save in 31.9% of the time taken by the built-in Text Editor. The result does not mean every editing task is faster: the editors expose different interaction models, and this benchmark does not measure human navigation, selection, typing, correction, table restructuring, or cognitive effort.

Fastmd still pays the cost of creating a Custom Webview before the first edit, so the built-in Text Editor reaches an editable state 12.86x faster. Fastmd's internal median work was 3.2 ms for Rust/WASM parsing and 3.5 ms for the first editable DOM. On reopen, cached parsing took 0 ms and the visual editor reopened in 148.0 ms. Hidden Fastmd tabs retain their Webview context.

Reproduce the benchmark and rebuild its animated result from the repository root:

```sh
node tests/fastmd-benchmark.cjs
python scripts/generate-fastmd-benchmark-gif.py --default-ready 99.7825 --fastmd-ready 1283.3049 --default-edit 1063.6362 --fastmd-edit 339.5519 --output extensions/fastmd/media/fastmd-benchmark.gif
```

## Markdown editing, without living in raw syntax

Fastmd turns VS Code Markdown files into a fast visual editor for blocks, tables, code, and Mermaid diagrams. Your file stays plain Markdown, your normal Git workflow stays intact, and you can switch back to source at any time.

## Start in one command

1. Open any `.md` file in VS Code.
2. Run `Fastmd: Open Markdown Visually` from the Command Palette.
3. Write visually, save normally, and keep the result as Markdown.

No account, cloud workspace, or document conversion is required.

## Why install Fastmd

- **Visual block editing**: work with headings, paragraphs, lists, quotes, dividers, and YAML front matter
- **Write docs faster**: edit bold, italic, strikethrough, and inline code directly
- **Tables without syntax wrestling**: add or remove rows and columns and control alignment
- **Code-friendly**: keep language labels and natural Tab indentation in code blocks
- **Live Mermaid diagrams**: preview diagrams while you edit with strict security settings
- **Reorder in seconds**: drag blocks or use the built-in move controls
- **Native VS Code workflow**: save state, Undo, Redo, and dirty-state tracking stay connected
- **Always Markdown**: VS Code's text document remains the source of truth
- **Local and private**: document content is processed inside VS Code, not on a remote service
- **Rust-powered conversion**: WebAssembly handles Markdown parsing and serialization

## Built for real Markdown work

Use Fastmd for READMEs, technical documentation, design notes, release notes, meeting records, and developer guides. When you need exact source control, run `Fastmd: Open Markdown Source` and continue in the normal VS Code editor.

## Editing model

Fastmd converts supported Markdown blocks into a visual editing model and writes canonical Markdown back to the same `TextDocument`. The first edit may normalize blank-line spacing or equivalent syntax. Unsupported syntax remains available as paragraph text, although it may not have a specialized control yet.

## Document appearance

Fastmd uses a white background and compact line height by default. Set document-specific colors and spacing in YAML front matter when needed:

```yaml
---
fastmd:
  background: "#ffffff"
  foreground: "#1f2328"
  line-height: 1.35
mermaid:
  theme: forest
  themeVariables:
    primaryColor: "#fde68a"
    lineColor: "#92400e"
---
```

Mermaid directives inside an individual diagram still take precedence over the document-level Mermaid defaults.

## Privacy and security

Documents are processed locally. Mermaid runs in strict mode, the Webview uses a restrictive content security policy, and no document content is sent to a remote service.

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
