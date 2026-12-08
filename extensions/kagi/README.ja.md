[![Marketplace](https://vsmarketplacebadges.dev/version/ShunsukeF.kagi-secret-guard.svg)](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.kagi-secret-guard) [![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://github.com/furukawa658/vscode-chat-tools/blob/main/LICENSE)

# Kagi: AIエージェントの機密情報ガード

APIキー、認証情報、秘密鍵、個人情報を含むファイルをAIコーディングエージェントへ調べさせる開発者向けの拡張機能である。Kagiは、ツール出力がエージェントへ届く前に機密値を型付きプレースホルダーへ置換し、登録済みプレースホルダーだけをローカル書き込み時に復元する。

[English](README.md)

> デモ素材は未公開である。

## クイックスタート

1. `ShunsukeF.kagi-secret-guard`をインストールし、VS Code 1.105.0以降で信頼済みのローカルワークスペースを開く。
2. Copilot Chatなど、VS Code MCPプロバイダー対応クライアントで**Kagi Secret Guard MCP**を承認する。
3. 機密情報を含むファイルを直接読み取らせず、エージェントへ`kagi_read_file`の利用を指示する。周辺コードを保った`{{KAGI:TYPE:NN}}`が返る。

人間が先に確認する場合は、**Kagi: Audit Workspace for Unsealed Secrets**を実行する。監査はファイルパス、件数、ルール型だけを返し、検出値を返さない。

## Kagi導入前後

| Kagiなし | Kagiあり |
| --- | --- |
| 生のAPIキーや顧客メールアドレスがファイル内容として返る可能性がある | `kagi_read_file`が型付きプレースホルダーを返すため、コードや設定の周辺を保ったまま調査できる |
| 手作業の伏字がコードやテストを壊す可能性がある | `kagi_write_file`が現在のVaultへ登録済みのプレースホルダーだけを復元する |
| 調査コマンドの標準出力へ秘密値が出る可能性がある | `kagi_exec_command`は既定では無効で、明示許可済みの実行ファイルをshellなしで起動し、出力を再度マスクする |

## MCPツール

| ツール | 動作 |
| --- | --- |
| `kagi_read_file` | UTF-8のワークスペースファイルを1件読み、認証情報とPIIを型付きプレースホルダーへ置換して返す |
| `kagi_write_file` | 登録済みプレースホルダーを復元し、アトミックに保存する。未登録・偽造トークンは書き込みを停止する |
| `kagi_exec_command` | 明示許可済み実行ファイルをshellなしで1件起動し、標準出力と標準エラーを再マスクして返す |
| `kagi_audit_workspace` | ファイルパス、検出件数、ルール型だけを返す。検出した生値は返さない |

## VS Codeコマンド

- **Kagi: Toggle Editor Ghost Masking**は画面共有中のエディタ上にある機密行を伏字化する。
- **Kagi: Audit Workspace for Unsealed Secrets**は上限付きでテキストファイルを検査する。
- **Kagi: Purge Local Secret Vault**は確認後にローカルのプレースホルダー対応表を完全消去する。実行後はKagi MCPサーバーを再起動する。

## カスタムルール

一般的なAI・クラウドキー、GitHub・Slackトークン、JWT、DB URI、秘密鍵、環境変数形式の機密値、メールアドレス、日本の電話番号、プライベートIPv4アドレスを標準で検知する。

プロジェクト固有の正規表現と完全一致の除外値は、ワークスペース直下の`.kagi.json`へ定義する。

```json
{
  "extraRules": [
    {
      "type": "INTERNAL_TENANT_ID",
      "regex": "\\bTNT-[0-9]{8}\\b"
    }
  ],
  "allowlist": [
    "dummy-test-key"
  ]
}
```

カスタム型名と正規表現を検証する。正規表現によるDoSを避けるため、可変繰返しは1個までとし、繰返しのネスト、後方参照、lookaround、大きな量指定子を拒否する。入力、ファイルサイズ、監査件数、コマンド引数、実行時間、出力サイズには上限がある。

## 保存先とプライバシー

Kagiは対応表を`.vscode/kagi.vault.enc`へ保存する。Vault全体をAES-256-GCMで暗号化してからディスクへ書き込む。256bitのワークスペース鍵はVS Code `SecretStorage`へ保存し、ローカルKagi MCPプロセスへだけ渡す。

現在の実装にテレメトリとクラウドAPI呼び出しはない。未信頼ワークスペースと仮想ワークスペースでは拡張機能を無効にする。VaultファイルはVSIXへ含めず、既存の`.gitignore`と`.copilotignore`へVaultパターンを追加する。Unixでは復元ファイルを所有者だけが読める権限で作成する。WindowsではワークスペースフォルダーのACLへ依存する。

暗号化Vaultはバックアップやパスワードマネージャーではない。消去後、既存プレースホルダーは復元できない。プロファイルの秘密ストレージとVaultの両方へアクセスできる攻撃者は対応表を復号できるため、ワークスペースとVS Codeプロファイルのローカルアクセスを制限する。

## コマンド実行は明示許可が必要

コマンド実行は既定では無効である。次の3条件がすべて成立した場合にだけ実行する。

- `kagi.commandExecution.enabled`が`true`である。
- 実行ファイルが`kagi.commandExecution.allowlist`へ完全一致で登録されている。
- MCPホストが承認を得た後にツール入力の`confirmed`が`true`となっている。

Kagiは`shell: false`でプロセスを起動し、シェルへ命令文字列を渡さない。子プロセスへ`KAGI_VAULT_KEY`を渡さない。標準出力と標準エラーには上限を設け、MCP結果へ返す前に再マスクする。許可前に実行ファイルと引数を確認する。

## 要件と制約

- VS Code 1.105.0以降と、信頼済みローカルワークスペースが必要である。
- 初版はマルチルートウィンドウの先頭ワークスペースだけを対象とする。
- 2MB超のファイル、バイナリ、ワークスペース外パス、symlink・junction越境、未登録プレースホルダーは拒否する。
- 許可済みプログラムは引数へ復元された値へアクセスできる。ローカルのプロセス一覧やプログラム自身のログへ値が出る可能性がある。利用可能なら、対象プログラム固有の安全な入力手段を使う。
- パターン検知は形式的証明ではない。独自形式や未知形式の機密情報には利用者側の確認が必要である。

## サポート

[GitHub Issues](https://github.com/furukawa658/vscode-chat-tools/issues)へ報告する。ライセンスはMITである。
