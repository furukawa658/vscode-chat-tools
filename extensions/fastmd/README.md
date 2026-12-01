# Fastmd

Fastmd is a visual Markdown editor for VS Code. Edit blocks, tables, code, and Mermaid diagrams while keeping the document as a normal Markdown file.

## Features

- Block editing for headings, paragraphs, lists, quotes, dividers, and YAML front matter
- Inline bold, italic, strikethrough, and inline-code editing
- Table editing with row, column, and alignment controls
- Code blocks with language labels and tab indentation
- Strict, live Mermaid preview
- Drag or button-based block reordering
- VS Code save, dirty-state, undo, and redo integration
- Rust WebAssembly parser and serializer for fast Markdown conversion

## Open a document

Open a Markdown file, then run `Fastmd: Open Markdown Visually` from the Command Palette. You can also use the editor-title action or choose `Reopen Editor With...` and select `Fastmd`.

Use `Fastmd: Open Markdown Source` to return to the normal VS Code text editor.

## Editing model

VS Code's `TextDocument` remains the source of truth. Fastmd converts supported block types into an editable model and writes canonical Markdown back to the document. This means blank-line spacing and some equivalent Markdown syntax may be normalized after the first edit. Unsupported syntax remains available as paragraph text, but it may not provide a specialized visual control.

## Privacy and security

Fastmd processes documents locally. Mermaid runs with strict security settings and the Webview uses a restrictive content security policy. No document content is sent to a remote service.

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
