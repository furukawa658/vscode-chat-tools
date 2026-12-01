# Fastmd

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
