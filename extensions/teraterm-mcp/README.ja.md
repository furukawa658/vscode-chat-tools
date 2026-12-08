# Tera Term MCP

[English](https://github.com/furukawa658/vscode-chat-tools/blob/main/extensions/teraterm-mcp/README.md) | [日本語](https://github.com/furukawa658/vscode-chat-tools/blob/main/extensions/teraterm-mcp/README.ja.md) | [简体中文](https://github.com/furukawa658/vscode-chat-tools/blob/main/extensions/teraterm-mcp/README.zh-CN.md) | [Español](https://github.com/furukawa658/vscode-chat-tools/blob/main/extensions/teraterm-mcp/README.es.md)

Copilot Chat から **Tera Term** 経由でネットワーク機器、サーバー、シリアルコンソールを操作する拡張機能。人間が確認する前提(AI-IN-THE-LOOP)で使う。

Tera Term には外部から操作する公式APIがない。この拡張はTTLマクロを一時生成して `ttpmacro.exe` で実行し、セッションログを読み取り、秘密情報をマスクしてエージェントへ返す。

## ツール

| ツール | 内容 |
| :--- | :--- |
| `list_serial_ports` | このPCのCOMポートを一覧する(読取専用)。 |
| `list_saved_credentials` | Windows資格情報マネージャーの `TeraTermMCP:<名前>` を一覧する。パスワードは返さない。 |
| `run_teraterm_session` | SSH・Telnet・シリアルで接続してコマンドを順に実行し、マスク済みログと状態(`ok`・`connect_failed`・`command_timeout`)を返す。 |

## セットアップ

1. Tera Term 5(または4.106以降)を導入する。標準の導入先は自動検索する。それ以外は設定 `teraterm-mcp.ttpmacroPath` を指定する。
2. SSHの認証情報を1回登録する。AIには名前だけが見える。

   ```powershell
   cmdkey /generic:TeraTermMCP:router1 /user:admin /pass:<パスワード>
   ```

3. Copilot Chat で「192.0.2.10 に資格情報 router1 で接続して `show version` を実行して」と依頼する。

## 安全策

- パスワードは実行時に資格情報マネージャーから読み、設定へ保存しない。返却ログでは `********` に置換する。
- 読めるのは `TeraTermMCP:` で始まる資格情報だけ。
- ホスト名・ユーザー名・資格情報名を検証し、TTL文字列をエスケープしてマクロ注入を防ぐ。
- `reload`・`write erase`・`shutdown`・`rm -rf` などは、`;`・`&&`・`||`・`|` の後ろも含めて拒否する。
- 一時マクロとログは毎回削除する。タイムアウト時はTera Termのプロセスツリーごと終了する。

## 制約

- Windows専用。空白を含むパスワードは非対応。
- パスワードは一時マクロ内のコマンドライン引数として `ttpmacro` に渡る。専用の低権限アカウントを使う。

## ライセンス

MIT
