[![Marketplace](https://img.shields.io/visual-studio-marketplace/v/ShunsukeF.ja-biz-lint)](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.ja-biz-lint)
[![Repository](https://img.shields.io/badge/GitHub-repository-181717?logo=github)](https://github.com/furukawa658/vscode-chat-tools/tree/main/extensions/ja-biz-lint)
[![License](https://img.shields.io/badge/license-MIT-blue.svg)](https://github.com/furukawa658/vscode-chat-tools/blob/main/LICENSE)

# JA Biz Lint - ビジネス日本語の読みやすさ診断

VS Codeで日本語ビジネス文書を読みやすくする人とAIエージェント向けの拡張機能である。読みづらさを具体的なルールで検出し、確定的に置換できる箇所をQuick Fixで修正する。

Markdownとプレーンテキストを、同梱RustバイナリとLinderaの内蔵辞書でローカル解析する。解析のために文書本文を外部LLMへ送信しない。

English: [README.md](https://github.com/furukawa658/vscode-chat-tools/blob/main/extensions/ja-biz-lint/README.md)

## 診断ルール

| ルール | 検出内容 | Quick Fix |
| --- | --- | :---: |
| BIZ-01 | 極端な長文、均一すぎる文長 | なし |
| BIZ-02 | 「の」の連鎖、形式名詞の過多 | なし |
| BIZ-03 | 同じ文末の反復、文末表現の偏り | なし |
| BIZ-04 | 主語と述語の距離 | なし |
| BIZ-05 | 抽象漢語、漢字の連続、語彙の反復 | なし |
| BIZ-06 | 受動態の集中 | なし |
| BIZ-07 | 二重敬語、「させていただく」の連続 | あり |
| BIZ-08 | クッション言葉・曖昧表現の集中 | なし |
| BIZ-09 | カタカナビジネス用語の過密 | なし |
| BIZ-10 | 読点過多、主題「は」の重複 | なし |
| BIZ-11 | 表記ゆれ、全角英数字 | あり |

JA Biz Lintは文章の改善候補を示す道具である。スコアは著者が人間かAIかを判定せず、自然さや事実性を証明しない。

## はじめ方

1. 拡張機能をインストールする。

```bash
code --install-extension ShunsukeF.ja-biz-lint
```

2. 日本語のMarkdownまたはプレーンテキストを開く。
3. ステータスバーのスコアと「問題」パネルの診断を確認する。
4. 対応する波線で`Ctrl+.`（`Cmd+.`）を押すか、`JA Biz Lint: Fix All Auto-Fixable Issues in Document`を実行する。

## Quick Fixと部分無視

二重敬語、選択した表記ゆれ、全角英数字には確定的なQuick Fixを返す。一括修正は文書末尾から置換し、UTF-16位置のずれを防ぐ。

引用文や承認済み定型文は、次のコメントで除外できる。

```markdown
<!-- ja-biz-lint-disable-next-line BIZ-07 -->
おっしゃられる通りです。

<!-- ja-biz-lint-disable BIZ-09, BIZ-10 -->
この区間ではカタカナ語密度と読点数を検査しない。
<!-- ja-biz-lint-enable -->
```

## 文書プロファイル

- `business`: 提案書、社外メール、報告書
- `technical`: 仕様書、設計書、README
- `casual`: 日報、チャット下書き

文長、カタカナ語、読点数の閾値を切り替える。固有名詞は`ja-biz-lint.customDictionary`へ登録する。

## AIエージェント連携

MCP server definition provider経由で`lint_business_japanese`を登録する。入力は`text`またはUTF-8ファイルの絶対パス`file_path`に加え、`target_score`、`profile`、`disabled_rules`、`custom_dictionary`を任意で指定できる。

出力には`naturalness_score`、`target_score`、`profile`、`status`、`needs_self_repair`、`auto_fixable_count`、`diagnostics`、`agent_instruction`を含む。確定的に置換できる診断はUTF-16列を持つ`fix`を返す。AIエージェントはfixを適用し、残る警告を直した後に再解析する。

## 設定

| 設定 | 既定値 | 用途 |
| --- | --- | --- |
| `ja-biz-lint.enabled` | `true` | 編集後の自動解析 |
| `ja-biz-lint.debounceMs` | `400` | 編集後の待機時間 |
| `ja-biz-lint.profile` | `business` | 文書種別の閾値 |
| `ja-biz-lint.targetScore` | `80` | 達成目標を表示 |
| `ja-biz-lint.disabledRules` | `[]` | 指定ルールを無効化 |
| `ja-biz-lint.customDictionary` | `[]` | 固有用語を密度警告から除外 |

## 動作要件とプライバシー

- VS Code `1.105.0`以降
- 日本語のMarkdownとプレーンテキスト
- Windows x64、Linux x64/arm64、macOS x64/arm64
- 内蔵バイナリを実行するため信頼済みワークスペースが必要

コードフェンス、見出し、表、空行、水平線は解析対象外である。文書本文は標準入力を通じて同梱のローカルプロセスだけへ渡す。解析で外部LLMやサーバーへ文書を送信しない。MCPファイル解析はクライアントが指定した絶対パスを読む。

## コマンド

- `JA Biz Lint: Analyze Current Document`
- `JA Biz Lint: Fix All Auto-Fixable Issues in Document`

## 制限

- 日本語専用である
- 統計的閾値はビジネス文書向けの目安であり、全ての文書の正解ではない
- 短い文書では統計的な判断が安定しない場合がある
- 法務文書や承認済み定型文は、修正後の内容を利用者が確認する

## ライセンスと変更履歴

変更履歴: [CHANGELOG.md](https://github.com/furukawa658/vscode-chat-tools/blob/main/extensions/ja-biz-lint/CHANGELOG.md)

[MIT](https://github.com/furukawa658/vscode-chat-tools/blob/main/LICENSE)
