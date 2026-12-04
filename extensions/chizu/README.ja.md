[![Marketplace](https://img.shields.io/visual-studio-marketplace/v/ShunsukeF.chizu-mcp?label=Marketplace)](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.chizu-mcp) [![Installs](https://img.shields.io/visual-studio-marketplace/i/ShunsukeF.chizu-mcp)](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.chizu-mcp) [![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://github.com/furukawa658/vscode-chat-tools/blob/main/LICENSE)

# Chizu MCP: コードベース地図と影響範囲の追跡

ファイル全体を読まず、必要なシンボルと呼び出し元を絞って調べたいCopilot Chatエージェント向けである。Chizuはコードベース地図を返し、差分影響を追い、任意の適用前に変更をプレビューする。

[English](https://github.com/furukawa658/vscode-chat-tools/blob/main/extensions/chizu/README.md)

> デモ素材: ChizuのワークフローGIFは未公開である。

## Quick start

1. `ext install ShunsukeF.chizu-mcp`でインストールし、必要ならVS Codeを再読み込みする。
2. 信頼済みワークスペースを開き、Copilot ChatのMCP承認画面でChizuを許可し、言語拡張の索引作成を待つ。
3. `chizu://workspace/map`または`chizu_get_project_tree`から始め、対象シンボルと呼び出し元を追う。読み取り専用運用では`chizu.allowEdits`を`false`のままにする。

## 主なツール

| 区分 | ツール | 結果 |
| --- | --- | --- |
| 地図 | `chizu_get_project_tree`、`chizu_get_symbol_tree` | ファイル、シンボル、範囲、型を限定して返す |
| 読取 | `chizu_read_file_range`、`chizu_get_symbol_type_context` | 最大400行の範囲読取と型定義の参照 |
| 影響 | `chizu_find_symbol_callers`、`chizu_analyze_diff_impact` | 呼び出し元とGit差分シンボルの影響 |
| 構造 | `chizu_check_architecture_health` | 依存サイクル、層違反候補、重要ファイルの順位 |
| 変更 | `chizu_replace_symbol_body`、`chizu_rename_symbol_safely` | 既定はプレビュー。設定と明示要求がそろった場合だけ適用 |

## コマンドと設定

- VS Codeコマンド: `Chizu MCP: Show Status`
- `chizu.allowEdits`: 編集ツールの適用を許可する。既定値は`false`である。

## 要件、プライバシー、制限

- VS Code 1.105.0以降と、信頼済みワークスペースが必要である。
- 参照、型、rename、診断の精度は対象言語拡張と索引状態に依存する。
- ソースデータはループバック限定のMCPチャネルを通して承認済みクライアントへ渡る。Chizu自体は外部サービスへ送らない。接続後のモデル利用はクライアント側の動作である。
- ワークスペース外のパスとオープンでないワークスペース参照へは拡張しない。呼び出し追跡は深さと件数に上限がある。
- 編集は`chizu.allowEdits`と明示的な適用要求の両方がない限りプレビューに止まる。

## サポート

[GitHub Issues](https://github.com/furukawa658/vscode-chat-tools/issues)。ライセンス: MIT。
