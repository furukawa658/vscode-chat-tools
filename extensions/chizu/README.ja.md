[![Marketplace](https://vsmarketplacebadges.dev/version/ShunsukeF.chizu-mcp.svg)](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.chizu-mcp) [![Installs](https://vsmarketplacebadges.dev/installs/ShunsukeF.chizu-mcp.svg)](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.chizu-mcp) [![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://github.com/furukawa658/vscode-chat-tools/blob/main/LICENSE)

![RepoMap MCPのASTマップと呼び出し元追跡](https://raw.githubusercontent.com/furukawa658/vscode-chat-tools/main/extensions/chizu/media/readme/chizu-mcp-demo.gif)

# RepoMap MCP: ASTコードベースマップと影響範囲の追跡

AIコーディングエージェントがファイル全体を読み込まず、必要なシンボル、型、呼び出し元だけを追跡するためのVS Code拡張である。旧称はChizu MCPで、互換性のためMarketplace IDは`ShunsukeF.chizu-mcp`、ツールIDは`chizu_*`のままである。

[English](https://github.com/furukawa658/vscode-chat-tools/blob/main/extensions/chizu/README.md)

## Quick start

1. `ext install ShunsukeF.chizu-mcp`でインストールし、必要ならVS Codeを再読み込みする。
2. 信頼済みワークスペースを開き、コマンドパレットから **RepoMap MCP: Initialize Agent Instructions** を実行する。
3. GitHub Copilot、Cursor、Claude Codeのいずれかを選ぶ。ほかのMCPクライアントでは、同じコマンドからローカルstdio形式の設定JSONをコピーする。
4. エージェントへ`chizu://workspace/map`の確認、対象シンボルの限定読取、呼び出し元の追跡を指示する。

読み取り専用で使う場合は、`chizu.allowEdits`を`false`のままにする。

## 選ぶべき理由

従来はエージェントが広範囲を検索し、巨大ファイルを全文読み込み、共有関数の呼び出し元を見落とす場合がある。RepoMap MCPは次の順で情報量を限定する。

```text
1. Map    -> chizu_get_project_tree
2. Read   -> chizu_get_symbol_tree + chizu_read_file_range
3. Trace  -> chizu_find_symbol_callers + chizu_analyze_diff_impact
4. Guard  -> preview edits, validate diagnostics, roll back on failure
```

## 主な機能

### トークン節約量の推定をステータスバーで表示

- MCPの限定読取が成功するたびに、VS Code右下の表示を更新する。
- ホバーすると、本日と累計の推定節約量、呼び出し回数、ツール別の削減率を確認できる。
- クリックすると、共有用サマリーのコピーまたは統計のリセットを選べる。
- 推定値はファイルの`fs.stat`サイズとMCP応答長から算出する。モデル事業者の請求トークン数とは異なる。

### ASTベースの限定探索と影響調査

- Tree-sitter WASMとVS Code Language Serviceを組み合わせる。
- プロジェクト、シンボル、最大400行の範囲、型定義だけを返す。
- VS Codeの参照検索で呼び出し元、Git差分、依存サイクル、層違反候補を調べる。

### プレビューと自動ロールバックを備えた編集

- `chizu_replace_symbol_body`と`chizu_rename_symbol_safely`は既定でプレビューのみである。
- `chizu.allowEdits: true`と明示的な`apply: true`の両方がある場合だけ適用する。
- 構文エラーまたは新しい診断エラーが発生した場合はロールバックする。

## 主なツール

| 区分 | ツール | 結果 |
| :--- | :--- | :--- |
| 地図 | `chizu_get_project_tree`、`chizu_get_symbol_tree` | ファイル、シンボル、範囲を限定して返す |
| 読取 | `chizu_read_file_range`、`chizu_get_symbol_type_context` | 最大400行の範囲読取と型定義の参照 |
| 影響 | `chizu_find_symbol_callers`、`chizu_analyze_diff_impact` | 呼び出し元とGit差分シンボルの影響 |
| 構造 | `chizu_check_architecture_health` | 依存サイクル、層違反候補、重要ファイルの順位 |
| 変更 | `chizu_replace_symbol_body`、`chizu_rename_symbol_safely` | プレビューまたは安全ゲート付き適用 |

## コマンドと設定

- `RepoMap MCP: Initialize Agent Instructions`: 既存内容を保持し、マーカー付き設定だけを追加・更新する。MCP設定JSONをクリップボードへコピーできる。
- `RepoMap MCP: Show Status`: ループバックブリッジと本日の節約推定を表示する。
- `RepoMap MCP: Show Token Savings`: サマリーのコピーと統計のリセットを行う。
- `chizu.allowEdits`: 編集ツールの適用を許可する。既定値は`false`である。

コピーしたMCP設定には、現在のVS Codeセッションだけで有効なトークンとポートが含まれる。共有せず、VS Code再起動後は設定をコピーし直す。

## 対応言語

内蔵Tree-sitter WASMパーサーはTypeScript、TSX、JavaScript、JSX、Python、C#に対応する。ほかの言語も、対応するVS Code言語拡張が参照、型定義、rename、診断を提供すれば利用できる。

## 要件、プライバシー、制限

- VS Code 1.105.0以降と、信頼済みワークスペースが必要である。
- 参照、型、rename、診断の精度は対象言語拡張と索引状態に依存する。
- ブリッジは`127.0.0.1`だけで待ち受け、開いているワークスペースごとに別のランダムセッショントークンで保護する。RepoMap MCP自体はソースを外部サービスへ送らない。接続後のモデル利用はクライアント側の動作である。
- トークン節約推定はVS Code `globalState`に保存する。
- ワークスペース外のパスへはアクセスせず、呼び出し元追跡は深さと件数に上限がある。
- 編集は`chizu.allowEdits`と明示的な適用要求の両方がない限りプレビューに止まる。

## サポート

[GitHub Issues](https://github.com/furukawa658/vscode-chat-tools/issues)。ライセンス: MIT。
