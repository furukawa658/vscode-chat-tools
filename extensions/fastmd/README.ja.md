# Fastmd

FastmdはVS Code向けのビジュアルMarkdownエディタである。ブロック、表、コード、Mermaidを直接編集しながら、ファイルは通常のMarkdownとして保存できる。

## 機能

- 見出し、段落、リスト、引用、区切り、YAML front matterのブロック編集
- 太字、斜体、取り消し線、インラインコードの編集
- 行、列、文字揃えを操作できる表編集
- 言語指定とTabインデントに対応したコードブロック
- strict設定のMermaidライブプレビュー
- ドラッグまたはボタンによるブロック並べ替え
- VS Codeの保存、変更状態、Undo、Redoとの連携
- 高速なRust WebAssemblyパーサとシリアライザ

## 文書を開く

Markdownファイルを開き、コマンドパレットから `Fastmd: Open Markdown Visually` を実行する。エディタタイトルの操作、または `Reopen Editor With...` から `Fastmd` を選択しても開ける。

通常のVS Codeテキストエディタへ戻る場合は `Fastmd: Open Markdown Source` を実行する。

## 編集モデル

VS Codeの `TextDocument` を正式な保存先とし、Fastmdは対応ブロックを編集モデルへ変換して正規化したMarkdownを書き戻す。初回編集後に空行間隔や同等のMarkdown記法が正規化される場合がある。専用コントロールを持たない構文は段落テキストとして保持するが、専用UIは提供しない。

## プライバシーとセキュリティ

文書はローカルで処理する。Mermaidはstrictセキュリティ設定で動作し、Webviewは制限付きCSPを使う。文書内容をリモートサービスへ送信しない。

## ソースからのビルド

```sh
bun install --frozen-lockfile
rustup target add wasm32-unknown-unknown
bun run build
cargo test --manifest-path extensions/fastmd/rust-core/Cargo.toml
bun test tests/fastmd.test.ts
```

## License

MIT
