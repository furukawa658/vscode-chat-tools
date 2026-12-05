[![Marketplace](https://img.shields.io/visual-studio-marketplace/v/ShunsukeF.ja-biz-lint)](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.ja-biz-lint)
[![Repository](https://img.shields.io/badge/GitHub-repository-181717?logo=github)](https://github.com/furukawa658/vscode-chat-tools/tree/main/extensions/ja-biz-lint)
[![License](https://img.shields.io/badge/license-MIT-blue.svg)](https://github.com/furukawa658/vscode-chat-tools/blob/main/LICENSE)

# JA Biz Lint - ビジネス日本語の読みやすさ診断

VS Codeで日本語のビジネス文書を書く人とAIエージェントのための拡張機能である。Markdownまたはプレーンテキストの現在内容から、読みづらさの候補を検出し、次の修正対象を具体的に返す。

解析はVSIXへ内包したRustバイナリと日本語辞書だけで行う。診断を計算するために外部LLMやネットワークへ文書を送信しない。

English: [README.md](https://github.com/furukawa658/vscode-chat-tools/blob/main/extensions/ja-biz-lint/README.md)

## 検出する観点

- BIZ-01: 90文字超の長文、均一すぎる文長リズム
- BIZ-02: 「の」の連鎖、形式名詞の過多
- BIZ-03: 同じ文末の反復、文末分布
- BIZ-04: 主語と述語の距離
- BIZ-05: 抽象サ変名詞、漢字の連続、抽象接続詞、Yule's K
- BIZ-06: 受動態の集中

JA Biz Lintは文章の改善候補を示す道具である。文章の著者がAIか人か、自然さが完全であるかを判定しない。

## はじめ方

1. 拡張機能をインストールする。

```bash
code --install-extension ShunsukeF.ja-biz-lint
```

2. Markdownまたはプレーンテキストを開く。
3. 文章を編集すると、右下のステータスバーへ自然度スコア、VS Codeの「問題」へ行単位の診断と修正案が表示される。
4. `JA Biz Lint: Analyze Current Document`で手動再解析する。

## AIエージェント連携

MCP server definition provider経由で`lint_business_japanese`を登録する。入力は`text`またはUTF-8ファイルの絶対パス`file_path`である。

- `naturalness_score`: 総合目安
- `summary`: 文数、形態素数、CV、形式名詞率、Yule's K、受動態率
- `diagnostics`: ルールID、位置、抜粋、修正案
- `needs_self_repair`: 再修正の要否
- `agent_instruction`: AIエージェント向けの次の作業

警告を直した後は同じツールを再実行する。スコアだけを著者判定へ使わない。

## 設定

| 設定 | 既定値 | 用途 |
| --- | ---: | --- |
| `ja-biz-lint.enabled` | `true` | 編集後の自動解析 |
| `ja-biz-lint.debounceMs` | `400` | 解析開始までの待ち時間 |

## 前提と制限

- VS Code `1.105.0`以降
- 対象は日本語のMarkdownとプレーンテキスト
- Windows x64、Linux x64/arm64、macOS x64/arm64
- 信頼済みワークスペースが必要
- コードフェンス、見出し、空行、表、水平線は解析対象外
- 短い文章では統計的な判断が安定しない場合がある

## プライバシー

文書本文は標準入力を通じて同梱のローカルプロセスだけへ渡す。外部LLMへ送信しない。MCPのファイル解析では、クライアントが指定したファイルを読む。

## ライセンス

変更履歴: [CHANGELOG.md](https://github.com/furukawa658/vscode-chat-tools/blob/main/extensions/ja-biz-lint/CHANGELOG.md)

[MIT](https://github.com/furukawa658/vscode-chat-tools/blob/main/LICENSE)
