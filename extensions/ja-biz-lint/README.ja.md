[![Marketplace](https://vsmarketplacebadges.dev/version/ShunsukeF.ja-biz-lint.svg)](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.ja-biz-lint) [![Installs](https://vsmarketplacebadges.dev/installs/ShunsukeF.ja-biz-lint.svg)](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.ja-biz-lint)
[![Repository](https://img.shields.io/badge/GitHub-repository-181717?logo=github)](https://github.com/furukawa658/vscode-chat-tools/tree/main/extensions/ja-biz-lint)
[![License](https://img.shields.io/badge/license-MIT-blue.svg)](https://github.com/furukawa658/vscode-chat-tools/blob/main/LICENSE)

# JA Biz Lint - ビジネス日本語の品質ゲート

日本語のビジネス文書を書くAIエージェント向けのMCP品質ゲートである。結果を `pass` か `reject` で返し、直すべき指摘を `blocking` に並べる。不合格の文書は保存せず、書き換えで数値・日付・ID・否定・条件が変わっていないかも検査する。

解析は同梱のRustバイナリとLinderaの埋め込み辞書でローカルに実行し、本文を外部サービスへ送らない。

English: [README.md](https://github.com/furukawa658/vscode-chat-tools/blob/main/extensions/ja-biz-lint/README.md)
## 0.6.1の更新内容

- 版とインストール数のMarketplaceバッジに、現在有効なVS Marketplaceバッジエンドポイントを使用する。
- パッケージ、変更履歴、Rust MCPサーバーのリリース版を一致させる。
## 0.6.0の更新内容

スライドだけでなく、仕事の文書全般の校正ループへ対象を広げた。

- **文書型profile**: 既存profileに、`minutes`、`guide`、`manual`、`memo`、`email`を追加した。
- **読解負荷のadvisory**: 二重否定、長い漢字連続、長文内の埋もれた列挙を、合否を変えず候補として返す。
- **再検査差分**: 前回reportを`baseline_report`または`baseline_path`で渡すと、`resolved`、`new`、`persisting`を返す。
- **既存のスライド工程**: storyline、文書間照合、PPTX本文、SLIDEX-RAY連携は継続して使える。

## クイックスタート

1. VS Code Marketplaceから `ShunsukeF.ja-biz-lint` をインストールする。
2. ワークスペースを信頼し、AIエージェントへ `JA Biz Lint MCP` サーバーの利用を許可する。
3. AIエージェントに、`lint_japanese` へ `text` または `file_path` を渡させる。`blocking` を直した後、`status` が `pass` になるまで再検査する。

合格した `.md` または `.txt` だけを保存させる場合は、`write_japanese_document` を使う。

## MCPツール

拡張機能は `JA Biz Lint MCP` サーバーを登録する。0.3.0以降、エディターの診断表示・コマンド・設定はない。

| ツール | 用途 |
| --- | --- |
| `lint_japanese` | `text`、Markdown/Textの `file_path`、またはPPTXの `file_path` を検査し、`status`・`blocking`・`advisory`・`score`・`summary` を返す。PPTX診断にはslide番号、本文またはnotes、段落位置を含める。 |
| `write_japanese_document` | 語を変えずに太字の記法を直してから検査し、`pass` のときだけ保存する。 |
| `verify_rewrite` | `original` と `rewritten` を比べ、意味に関わる差があれば `reject` を返す。表記だけの差は無視する。 |
| `lint_storyline` | storyline YAMLの必須章、根拠、計算、未確認事項、体制・工程・リスク・代替案を検査し、指定時はdesign JSONまたはPPTXの本文と照合する。 |
| `lint_corpus` | Markdown、YAML、PPTXを2件以上まとめ、用語・数値・日付・状態・参照の不一致候補を返す。 |
| `validate_slide_run` | JA Biz LintとSLIDEX-RAYのreportをcontent、layout、visual、人間判断待ちのgateへ統合する。 |

`lint_japanese` と `write_japanese_document` は、`profile`、`disabled_rules`、`custom_dictionary`、`vocabulary_path`、`vocabulary_preset` に加え、固有名詞や引用のための `allow` を受け付ける。文書型は `proposal`、`plan`、`approval`、`report`、`presentation`、`minutes`、`guide`、`manual`、`memo`、`email`である。従来の `business`、`technical`、`casual` も使える。文書型に応じて `PROFILE-STRUCTURE`、`PROFILE-EVIDENCE`、文章長を適用し、`email`だけは固定テンプレートを強制せず文章ルールを中心に検査する。`presentation` は本文だけを検査し、文字サイズ、座標、配色、配置は扱わない。従来の `term` と空でない `reason` に加え、構造化文書では `path`、`original`、`source_sha256` を同時に指定する。位置、全文、原稿hashのいずれかが変わった場合は例外を適用せずblockingに戻す。原文から残した行を不合格にしないための `original` または `original_path` も指定できる。

再検査では、前回のreportを`baseline_report`で直接渡すか、許可root内のUTF-8 JSONを`baseline_path`で1つだけ渡す。`diff.resolved`、`diff.new`、`diff.persisting`を追加するが、`status`、`blocking`、`advisory`は変更しない。`READ-01`の二重否定候補、`READ-02`の長い漢字連続、`READ-03`の埋もれた列挙候補はadvisoryとして返す。修正後に意味と読みやすさが保たれるかはAI agentが文脈で判断する。

`vocabulary_preset: "slide-business-ja"` を指定すると、スライド向けの禁止語とビッグワードを組込み語彙として検査する。個別辞書の `vocabulary_path` または `JA_BIZ_LINT_VOCABULARY` を指定した場合は、外部辞書をプリセットより優先する。同じ語句は1件のfindingへまとめる。

PPTXではスライド本文と発表者ノートの表示文字だけを読み、画像内文字、SmartArt変換前文字、暗号化内容は未検査として報告する。図形の位置・重なり・文字切れは SLIDEX-RAY の対象であり、JA Biz Lintでは検査しない。

`verify_rewrite` は `protected_values: [{ label, value }]` を受け付ける。担当者、期限、結論、確度表示などの指定値が原文から消えるか出現回数が変わると、`protected_changes` に名称と件数を返してrejectする。

`lint_storyline` は `text` または絶対パスのUTF-8 YAML `file_path` を受け付ける。任意でインラインの `design`、`design_path`、`pptx_path` の1つを指定すると、主張の完全一致、推測・未確認の目印、計算値、判断事項・レビュー依頼スライドを表示文字に照合する。PPTXの図形位置・重なり・文字切れはSLIDEX-RAYの責務であり、JA Biz Lintでは検査しない。

`lint_corpus` は絶対パスの `paths` を2件以上と、任意の `terms: [{ preferred, variants }]` を受け付ける。明示辞書の表記違いは `confirmed`、日付・金額・単位・状態・マイルストーン・ページ参照・営業日数の値差は `candidate` として返す。検出結果は `within-document` と `cross-file` を分け、欠落した文書も示す。どの用語や値が業務上正しいかは判定せず、文書を自動書換えしない。

`/slide` の最終検査では、内容は `lint_storyline` と `lint_corpus`、`layout` と `visual` はSLIDEX-RAYで検査し、共通の `run_id`、成果物パスとSHA-256、両方の `report_path`、人間判断待ちを `validate_slide_run` へ渡す。`1.0`契約は各findingの生成元とreport pathを保持し、`content`、`layout`、`visual`、`human_pending` を別gateで返す。hash不一致、unsupported、rollback failure、必須report欠落は`passed`にしない。overflow、overlap、safe marginの修復はSLIDEX-RAYのallowlistだけに制限し、構造意図が不明ならJA Biz Lintで図形を変えず再生成へ戻す。

## 合否の定義

- `blocking` が1件でもあれば `reject` になる。対象は、AIらしい型（空句、翻訳調、抽象対象への比喩動詞、数の宣言、構成の予告、ダッシュ、絵文字、行末のコロン、中身のない文末の反復、対比の反復、太字ラベルの箇条書き）、使わない語、具体化されていないビッグワード、二重敬語（BIZ-07）、表記揺れ（BIZ-11）である。
- `advisory` は合否に影響しない。BIZ-01〜BIZ-06、BIZ-08〜BIZ-10、READ-01〜READ-03の読みやすさの信号、弱い文体の信号、確認範囲や根拠の表示がない断定候補を含む。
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
