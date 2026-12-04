# Fastmd

## Markdownを、見た目を操作しながら書く

Fastmdは、VS CodeのMarkdownファイルをブロック、表、コード、Mermaidに対応した高速ビジュアルエディタへ変える。保存結果は通常のMarkdownで、既存のGit運用を変えずに使える。必要なときはワンクリックでソース表示へ戻れる。

## コマンド一つで開始する

1. VS Codeで任意の `.md` ファイルを開く。
2. コマンドパレットから `Fastmd: Open Markdown Visually` を実行する。
3. 見た目を編集し、通常どおり保存する。

アカウント、クラウド、文書変換は不要である。

## Fastmdを導入する理由

- **直感的なブロック編集**: 見出し、段落、リスト、引用、区切り、YAML front matterを操作する
- **速く文章を整える**: 太字、斜体、取り消し線、インラインコードを直接編集する
- **表をストレスなく編集する**: 行、列、位置揃えを視覚的に変更する
- **コードを扱いやすくする**: 言語指定とTabインデントを保持する
- **文書内を検索する**: `Ctrl/Cmd+F`で検索し、ハイライトした一致箇所を前後へ移動する
- **Mermaidをすぐ確認する**: strict設定のライブプレビューで図を編集する
- **並べ替えも数秒**: ドラッグまたは移動ボタンでブロックを入れ替える
- **VS Codeの操作を維持する**: 保存、Undo、Redo、変更状態を引き継ぐ
- **ファイルは常にMarkdown**: VS Codeのテキスト文書を正式な保存先にする
- **ローカルで処理する**: 文書内容を外部サービスへ送信しない
- **Rustで変換する**: WebAssemblyパーサとシリアライザで高速に処理する

## 実務のMarkdownへ

README、技術文書、設計メモ、リリースノート、議事録、開発ガイドで使える。正確なソース編集が必要な場合は `Fastmd: Open Markdown Source` で通常のVS Codeエディタへ戻る。

## 編集モデル

Fastmdは対応するMarkdownブロックを視覚編集モデルへ変換し、正規化したMarkdownを同じ `TextDocument` へ書き戻す。初回編集時に空行間隔や等価な構文が変わる場合がある。専用コントロールを持たない構文は段落テキストとして保持するが、専用UIはまだ提供しない。

front matterの文書背景色は、コード、表、front matter、検索、Mermaidプレビューへ適用する。Mermaid固有の指定は文書レベルの初期値より優先する。

## プライバシーとセキュリティ

文書はローカルで処理する。Mermaidはstrictモードで動作し、Webviewは制限付きCSPを使う。文書内容をリモートサービスへ送信しない。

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
