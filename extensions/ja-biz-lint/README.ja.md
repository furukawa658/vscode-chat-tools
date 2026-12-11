[![Marketplace](https://img.shields.io/visual-studio-marketplace/v/ShunsukeF.ja-biz-lint)](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.ja-biz-lint)
[![Repository](https://img.shields.io/badge/GitHub-repository-181717?logo=github)](https://github.com/furukawa658/vscode-chat-tools/tree/main/extensions/ja-biz-lint)
[![License](https://img.shields.io/badge/license-MIT-blue.svg)](https://github.com/furukawa658/vscode-chat-tools/blob/main/LICENSE)

# JA Biz Lint - ビジネス日本語の品質ゲート

日本語のビジネス文書を書くAIエージェント向けのMCP品質ゲートである。結果を `pass` か `reject` で返し、直すべき指摘を `blocking` に並べる。不合格の文書は保存せず、書き換えで数値・日付・ID・否定・条件が変わっていないかも検査する。

解析は同梱のRustバイナリとLinderaの埋め込み辞書でローカルに実行し、本文を外部サービスへ送らない。

English: [README.md](https://github.com/furukawa658/vscode-chat-tools/blob/main/extensions/ja-biz-lint/README.md)

## MCPツール

拡張機能は `JA Biz Lint MCP` サーバーを登録する。0.3.0以降、エディターの診断表示・コマンド・設定はない。

| ツール | 用途 |
| --- | --- |
| `lint_japanese` | `text` または `file_path` を検査し、`status`・`blocking`・`advisory`・`score`・`summary` を返す。 |
| `write_japanese_document` | 語を変えずに太字の記法を直してから検査し、`pass` のときだけ保存する。 |
| `verify_rewrite` | `original` と `rewritten` を比べ、意味に関わる差があれば `reject` を返す。表記だけの差は無視する。 |

`lint_japanese` と `write_japanese_document` は、`profile`、`disabled_rules`、`custom_dictionary`、`vocabulary_path` に加え、固有名詞や引用のための `allow`（`term` と空でない `reason`）を受け付ける。原文から残した行を不合格にしないための `original` または `original_path` も指定できる。

## 合否の定義

- `blocking` が1件でもあれば `reject` になる。対象は、AIらしい型（空句、翻訳調、抽象対象への比喩動詞、数の宣言、構成の予告、ダッシュ、絵文字、行末のコロン、中身のない文末の反復、対比の反復、太字ラベルの箇条書き）、使わない語、具体化されていないビッグワード、二重敬語（BIZ-07）、表記揺れ（BIZ-11）である。
- `advisory` は合否に影響しない。BIZ-01〜BIZ-06、BIZ-08〜BIZ-10の読みやすさの信号、弱い文体の信号、確認範囲や根拠の表示がない断定候補を含む。
- `score` は1,000字あたりの指摘数から求める0〜100の参考値である。合否は `score` ではなく `status` で判断する。

## 保存ゲートの設定

| 環境変数 | 用途 |
| --- | --- |
| `JA_BIZ_LINT_ROOTS` | `write_japanese_document` が書き込めるフォルダー（OSのパス区切りで複数指定）。未設定ならカレントディレクトリ。書き込めるのは `.md` と `.txt` だけで、既存ファイルには `overwrite: true` が必要。 |
| `JA_BIZ_LINT_LOG` | 保存ごとに1行を追記するJSONLファイル（任意）。 |
| `JA_BIZ_LINT_VOCABULARY` | ビッグワードと使わない語の表を持つMarkdown（任意）。呼出しごとの `vocabulary_path` が優先する。 |

## 動作要件

- MCPに対応したVS Code `1.105.0` 以降
- Windows x64、Linux x64/arm64、macOS x64/arm64のプラットフォーム別パッケージ
- 同梱のネイティブバイナリを実行するため、信頼済みワークスペース

## 制限

- 日本語だけを対象とする
- 規則はビジネス文書向けの経験則であり、普遍的な文体規則ではない
- 法務文書、契約文書、承認済みの定型文に適用する前に結果を人が確認する

## サポート

- [Issueを報告する](https://github.com/furukawa658/vscode-chat-tools/issues)
- [変更履歴](https://github.com/furukawa658/vscode-chat-tools/blob/main/extensions/ja-biz-lint/CHANGELOG.md)
- [サードパーティー表示](https://github.com/furukawa658/vscode-chat-tools/blob/main/extensions/ja-biz-lint/THIRD_PARTY_NOTICES.md)

ライセンスは [MIT](https://github.com/furukawa658/vscode-chat-tools/blob/main/LICENSE) である。
