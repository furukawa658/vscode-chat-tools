# Fastmd

> Fast visual Markdown editing. Plain text stays boss.

## Benchmark: Fastmd as the default editor

Measured on 2026-12-02 with VS Code 1.148.0 on Windows 11 and an Intel Core Ultra 5 235U. Each sample starts a fresh VS Code profile and opens the same 12,288-byte Markdown document with 200 paragraph blocks through the normal `vscode.open` command. The only benchmark variable is the Markdown default editor association: `default` for VS Code's built-in Text Editor or `fastmd.editor` for Fastmd. Three interleaved samples were measured for each association, followed by a close-and-reopen in the same profile.

![Fastmd first-open and reopen benchmark](media/fastmd-benchmark.gif)

The comparison ends when the editor is ready to represent the document: the built-in Text Editor is active, while Fastmd has parsed the Markdown and completed its first editable block DOM. This is stricter than measuring only when a tab icon appears.

| Default editor | First open | Reopen |
| --- | ---: | ---: |
| VS Code built-in text editor | 246.1 ms | 148.9 ms |
| Fastmd visual editor | 1194.4 ms | 222.5 ms |

Fastmd still pays the cost of creating a Custom Webview on the first open, so its initial ready time was 4.85x the built-in Text Editor. Startup preload, embedded initial document data, and direct first rendering reduced the previous 1333.2 ms result to 1194.4 ms, about 10%. Fastmd's own median work was 3.2 ms for Rust/WASM parsing and 3.1 ms for editable DOM rendering.

The close-and-reopen result uses Fastmd's parsed-block cache: WASM parsing fell from 3.2 ms to 0 ms, and the total reopen time was 222.5 ms. The Webview must still be recreated after the tab is closed, so VS Code remains faster at reopening as well. Hidden Fastmd tabs retain their Webview context.

These figures measure the first open and editable DOM completion. They do not claim faster typing, faster task completion, or lower end-to-end time for tables and block restructuring.

Reproduce the benchmark and rebuild its animated result from the repository root:

```sh
node tests/fastmd-benchmark.cjs
python scripts/generate-fastmd-benchmark-gif.py --default-first 246.0815 --fastmd-first 1194.3777 --default-reopen 148.9386 --fastmd-reopen 222.5066 --output extensions/fastmd/media/fastmd-benchmark.gif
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
