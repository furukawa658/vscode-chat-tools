[![Visual Studio Marketplace](https://img.shields.io/badge/Visual%20Studio%20Marketplace-ShunsukeF.teraterm--mcp-blue?logo=visualstudiocode)](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.teraterm-mcp) [![GitHub](https://img.shields.io/badge/GitHub-vscode--chat--tools-181717?logo=github)](https://github.com/furukawa658/vscode-chat-tools) [![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](https://github.com/furukawa658/vscode-chat-tools/blob/main/LICENSE)

# TERATERM-X-RAY

[English](https://github.com/furukawa658/vscode-chat-tools/blob/main/extensions/teraterm-mcp/README.md) | [日本語](https://github.com/furukawa658/vscode-chat-tools/blob/main/extensions/teraterm-mcp/README.ja.md) | [简体中文](https://github.com/furukawa658/vscode-chat-tools/blob/main/extensions/teraterm-mcp/README.zh-CN.md) | [Español](https://github.com/furukawa658/vscode-chat-tools/blob/main/extensions/teraterm-mcp/README.es.md)

Tera Term経由でネットワーク機器、サーバー、シリアルコンソールを調査・操作するAI agent向けの拡張機能である。接続前に要求内容を検査し、対象へコマンドを送る前の安全所見をルールID付きで返す。

Tera Termには外部操作用の公式APIがない。この拡張機能は一時TTLマクロと`ttpmacro.exe`を使い、マスク済みセッションログをCopilot Chatへ返す。agentのツール呼出しと対象へのアクセス許可は人間が判断する。

## クイックスタート

1. 拡張機能を導入する。

   ```powershell
   code --install-extension ShunsukeF.teraterm-mcp
   ```

2. Tera Term 5または4.106以降を導入する。`ttpmacro.exe`が標準導入先にない場合は`teraterm-mcp.ttpmacroPath`を設定する。
3. Windows資格情報マネージャーへSSHログインを登録する。AI agentへ渡るのはエントリ名だけである。

   ```powershell
   cmdkey /generic:TeraTermMCP:router1 /user:admin /pass:<password>
   ```

Copilot Chatへ「192.0.2.10に資格情報router1で接続する前に検査し、`show version`を実行して」と依頼する。

## 導入前と導入後

| 導入前 | TERATERM-X-RAY導入後 |
| :--- | :--- |
| 実行時に初めて無効な接続先や禁止コマンドが判明する。 | `preflight_teraterm_session`が接続せずに接続先、コマンド、暗号化、資格情報を検査する。 |
| ターミナル自動化へ破壊的コマンドが渡り得る。 | 再起動、消去、停止、削除とシェル連結された派生形を拒否する。 |
| セッション自動化のログへ資格情報が混入し得る。 | 実行時ログの登録済み秘密情報を`********`へ置換する。 |

## MCPツール

| ツール | 結果 |
| :--- | :--- |
| `preflight_teraterm_session` | 接続前に対象とコマンドを検査し、`ready`・`ready-with-warnings`・`blocked`とルールIDを返す。 |
| `list_serial_ports` | ローカルCOMポートを一覧する。 |
| `list_saved_credentials` | `TeraTermMCP:<name>`のエントリ名とユーザー名を一覧する。パスワードは返さない。 |
| `run_teraterm_session` | SSH・Telnet・シリアルで接続し、コマンドを順に実行してマスク済みログと状態を返す。 |

## プリフライト規則

| 規則 | 重大度 | 条件 |
| :--- | :--- | :--- |
| `TTX-001` | エラー | 破壊的コマンド、改行、制御文字を含む。 |
| `TTX-002` | 警告 | 転送暗号化のないTelnetを選択した。 |
| `TTX-003` | 警告 | 保存済み資格情報を指定せずSSHを選択した。 |
| `TTX-004` | エラー | ホスト、ポート、COMポート、ボーレート、資格情報名が不正である。 |

## 安全性とプライバシー

- パスワードは実行時にWindows資格情報マネージャーから読むだけで、拡張機能設定へ保存しない。
- 一覧・読取できるのは`TeraTermMCP:`で始まる資格情報だけである。
- ホスト名、ユーザー名、資格情報名を検証し、TTL文字列をエスケープしてマクロ注入を防ぐ。
- `;`・`&&`・`||`・`|`やコマンド置換の後にある危険なコマンドも検査する。
- 一時マクロとログは毎回削除する。タイムアウト時はTera Termのプロセスツリーを終了する。
- 返却ログからANSI端末シーケンスを除去し、既知の秘密情報をマスクする。

## 要件と制約

- Windows専用である。
- Tera Term 5または4.106以降と`ttpmacro.exe`が必要である。
- SSHパスワードは一時マクロのコマンドライン引数を経由するため、空白を含められない。専用の低権限アカウントを使う。
- ツール呼出しは実機・サーバーを操作する。承認前に要求とプリフライト結果を確認する。
- 無人の承認経路を追加せず、接続先のアクセス権限も変更しない。

## 設定

| 設定 | 既定値 | 用途 |
| :--- | :--- | :--- |
| `teraterm-mcp.ttpmacroPath` | 空 | `ttpmacro.exe`の絶対パス。空の場合はTera Termの標準導入先を探索する。 |

## サポート

問題は[GitHub Issues](https://github.com/furukawa658/vscode-chat-tools/issues)へ報告する。ライセンスは[MIT](https://github.com/furukawa658/vscode-chat-tools/blob/main/LICENSE)である。
