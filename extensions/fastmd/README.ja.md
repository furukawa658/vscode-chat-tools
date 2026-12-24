[![Marketplace](https://vsmarketplacebadges.dev/version/ShunsukeF.fastmd.svg)](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.fastmd) [![Installs](https://vsmarketplacebadges.dev/installs/ShunsukeF.fastmd.svg)](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.fastmd) [![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://github.com/furukawa658/vscode-chat-tools/blob/main/LICENSE)

# Fastmd: VS Code内のビジュアルMarkdownエディタ

VS Codeを離れずにMarkdownを視覚編集し、Git変更をブロック単位で確認し、日本語組版のA4 PDFへ出力できる。

Fastmdは通常の`.md`文書を編集し、Markdownを正式な保存形式として維持する。PDF出力には禁則処理、和文・欧文間の空き、見出しの組み方、ページ番号、表見出しの反復を適用する。

![Fastmdの選択ブロックコマンドバー](https://raw.githubusercontent.com/furukawa658/vscode-chat-tools/main/extensions/fastmd/media/readme/selection-command-bar.png)

選択したブロックを画面下部のコマンドバーから操作する。1ブロックだけでなく、`Shift+クリック`で範囲、`Ctrl/Cmd+クリック`で離れた複数ブロックを選べる。

[English](https://github.com/furukawa658/vscode-chat-tools/blob/main/extensions/fastmd/README.md)

## Quick start

1. `ext install ShunsukeF.fastmd`でインストールし、必要ならVS Codeを再読み込みする。
2. 信頼済みワークスペースで`.md`ファイルを開く。
3. `Fastmd: Open Markdown Visually`を実行し、ソースへ戻るときは`Fastmd: Open Markdown Source`を使う。
4. ツールバーの`Export`から自己完結HTML、日本語組版PDF、表示中スライドのPNGを保存する。MermaidビューアからPNGをコピー、またはPNG/SVGを保存できる。

## 要件、プライバシー、サポート

- VS Code 1.105.0以降が必要である。UI拡張として動作し、信頼されていないワークスペースでは利用できない。
- コマンドはビジュアル表示とソース表示の2つで、設定キーはない。
- MarkdownとMermaidはローカルWebview内で処理し、Fastmdは既定で文書内容をリモートへ送らない。任意のMermaid変換は利用者が明示操作した画像だけを、VS Codeで選択済みの言語モデルへ送る。
- HTML・PDF・PNG/SVG出力もローカルで実行する。PDFの直接出力はEdgeまたはChromeを使い、見つからない場合は印刷ダイアログへ切り替える。
- 初回編集で空行など同等表現が正規化される場合がある。未対応構文は専用UIを持たない場合がある。Custom Webviewの初回表示は、VS Code標準のテキストエディタより起動コストが大きい。
- [問い合わせと不具合報告](https://github.com/furukawa658/vscode-chat-tools/issues)。ライセンス: MIT。

## コマンド一つで開始する

1. VS Codeで任意の `.md` ファイルを開く。
2. コマンドパレットから `Fastmd: Open Markdown Visually` を実行する。
3. 見た目を編集し、通常どおり保存する。

アカウント、クラウド、文書変換は不要である。

## Fastmdを導入する理由

- **選択したブロックをまとめて操作する**: 型変換、上下移動、複製、削除を固定コマンドバーから行う
- **Markdownブロックをclipboardで移送する**: 選択した1個または複数のブロックを、通常のMarkdownとして`Ctrl/Cmd+C`、`Ctrl/Cmd+X`、`Ctrl/Cmd+V`でコピー、切り取り、貼り付けできる。コピー時は対応先へ書式付きHTMLも同時に渡す
- **文章を書きながら複数選択する**: 通常クリック、`Shift+クリック`、`Ctrl/Cmd+クリック`で選択方法を切り替える
- **キーボードから構造を変える**: `Alt+↑/↓`で移動し、`Ctrl/Cmd+Shift+D`で複製し、`Escape`で選択を解除する
- **直感的なブロック編集**: 見出し、段落、リスト、引用、区切り、YAML front matterを操作する
- **速く文章を整える**: 太字、斜体、取り消し線、インラインコードを直接編集する
- **表をストレスなく編集する**: 行、列、位置揃えを視覚的に変更し、Fit/Scroll表示を切り替える
- **表の列幅を変える**: 隣接する列境界をドラッグし、ダブルクリックで均等幅へ戻す。Markdownは変更しない
- **文書だけを拡大縮小する**: `Ctrl/Cmd+Plus`、`Minus`、`0`、`Ctrl/Cmd+マウスホイール`でVS Code全体を変えずに本文を拡大縮小する
- **構造をすばやく挿入する**: 空段落で`/h1`、`/code`、`/table`、`/mermaid`を入力して選択する
- **表を取り込む**: HTML表とExcel等のタブ区切りデータを編集可能なMarkdown表へ貼り付ける
- **画像を取り込む**: PNG、JPEG、WebP、GIFを`assets`へ保存し、相対Markdown画像として同じ場所へ表示する
- **コードを扱いやすくする**: 言語指定とTabインデントを保持する
- **文書内を検索する**: `Ctrl/Cmd+F`で検索し、ハイライトした一致箇所を前後へ移動する
- **長文を移動しやすくする**: 見出しセクションを折りたたみ、フォーカス表示とライブアウトラインで移動する
- **保存前後の編集を追跡する**: 最後の保存時点またはファイルを開いた時点から変更されたブロックを表示し、変更前後のMarkdownと個別復元に対応する
- **Auto Save中も履歴を残す**: Auto Saveが有効な場合はSession基準で追跡し、確認点を決めたら基準だけをリセットできる
- **自動整形と実編集を分ける**: 初回編集時のMarkdown正規化と、内容を書き換えたブロックを区別して表示する
- **外部編集を確認する**: AIツールや別エディタが更新したブロックを、その場で受け入れるか元へ戻せる
- **Git変更を確認する**: ブロック端のガターから、HEADとの差分範囲だけを元へ戻せる
- **ローカルコードを覗く**: 相対コードリンクをAlt+クリックし、`#L10-L25`を含む行と診断件数を文書内へ表示する
- **スライド投影する**: 水平線とH2見出しを区切りにし、矢印キーと画面内コントロールで移動する
- **文書を配布形式で出力する**: ローカル画像とMermaid SVGを埋め込んだ自己完結HTML、A4 PDF、16:9スライドPDF、表示中スライドのPNGへ出力する
- **Mermaidを画像として再利用する**: ダイアグラムビューアから2倍解像度PNGをコピーし、PNGまたはSVGファイルとして保存する
- **Mermaidをすぐ確認する**: ソースとプレビューを同じブロックで編集し、Auto-Fitで長いラベルと横長表示を整える
- **画像をMermaidへ変換する**: VS Codeに利用可能なマルチモーダルモデルがある場合だけ、貼付画像を明示操作で変換する
- **並べ替えも数秒**: 複数ブロックを選び、上下移動を一度で実行する
- **VS Codeの操作を維持する**: 保存、Undo、Redo、変更状態を引き継ぐ
- **ファイルは常にMarkdown**: VS Codeのテキスト文書を正式な保存先にする
- **既定でローカル処理する**: 編集とHTML・PDF・画像出力はローカルで完了し、任意の画像変換を明示操作した場合だけVS Codeの言語モデルを使う
- **大規模文書を段階描画する**: 画面外ブロックは描画を保留し、Mermaidは画面近傍へ入ったときに表示する
- **通常入力の通信量を絞る**: 変更ブロックだけを送り、Markdownの変更範囲だけをVS Code文書へ反映する
- **Rustで変換する**: WebAssemblyパーサとシリアライザで高速に処理する

## 実務のMarkdownへ

README、技術文書、設計メモ、リリースノート、議事録、開発ガイドで使える。正確なソース編集が必要な場合は `Fastmd: Open Markdown Source` で通常のVS Codeエディタへ戻る。

## 編集モデル

Fastmdは対応するMarkdownブロックを視覚編集モデルへ変換し、正規化したMarkdownを同じ `TextDocument` へ書き戻す。初回編集時に空行間隔や等価な構文が変わる場合がある。履歴表示では、自動整形だけのブロックと内容を書き換えたブロックを分けて示す。

編集履歴は、直近のディスク保存時点またはFastmdタブを開いた時点を基準にする。ブロック端の履歴ガターを選ぶと変更前後のMarkdownを確認し、そのブロックだけ標準の `WorkspaceEdit` で復元できる。VS CodeのAuto Saveが有効な場合はSession基準を初期選択し、保存後も履歴を残す。確認点を更新する場合はSession基準をリセットする。

専用コントロールを持たない構文は段落テキストとして保持するが、専用UIはまだ提供しない。front matterの文書背景色は、コード、表、front matter、検索、Mermaidプレビューへ適用する。Mermaid固有の指定は文書レベルの初期値より優先する。

```yaml
fastmd:
  background: "#ffffff"
  foreground: "#1f2328"
  line-height: 1.35
  zoom: 1.15
```

`fastmd.zoom`は`0.5`から`2.5`まで指定できる。未指定時の倍率、表のFit/Scroll、列幅比率はVS CodeのworkspaceStateへ保存し、Markdownには書き込まない。

## 出力

ツールバーの`Export`から、**自己完結HTML**、**PDF**、スライド表示時の**Current slide PNG**を選ぶ。HTMLにはローカル画像と描画済みMermaid SVGを埋め込む。

通常文書のPDFはA4とし、10.5pt相当の本文、句読点を考慮した禁則、和文・欧文間の空き、見出し間隔、ページ番号、表見出しの反復を適用する。長い表とコードはページをまたいで読み進められ、画像とMermaidは途中で分断しない。直接出力とブラウザー印刷へのフォールバックで同じ組版ルールを使う。

スライド表示では16:9横長のPDFへ出力し、現在のスライドは1600×900 PNGとして保存できる。選択ブロックのコピーではMarkdownと書式付きHTMLを同時にクリップボードへ保存し、ローカル画像も対応する貼付先で使える形式へ埋め込む。Mermaidビューアでは**Copy PNG**、**Save PNG**、**Save SVG**を使える。PDFとスライドPNGの直接出力にはシステムのEdgeまたはChromeを使う。Fastmdへブラウザー本体は同梱しないため、PDFはブラウザーがない環境で印刷ダイアログへ切り替える。

## プライバシーとセキュリティ

編集、HTML・PDF生成、PNG/SVG出力はローカルで完了する。Mermaidはstrictモードで動作し、Webviewは制限付きCSPを使う。PDF用の一時HTMLとブラウザープロファイルは終了後に削除する。利用者が画像変換を明示した場合だけ、対象画像をVS Codeで選択済みの言語モデルへ送る。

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
