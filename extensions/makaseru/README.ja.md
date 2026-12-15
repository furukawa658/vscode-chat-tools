[![Marketplace](https://vsmarketplacebadges.dev/version/ShunsukeF.makaseru-mcp.svg)](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.makaseru-mcp) [![Installs](https://vsmarketplacebadges.dev/installs/ShunsukeF.makaseru-mcp.svg)](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.makaseru-mcp) [![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://github.com/furukawa658/vscode-chat-tools/blob/main/LICENSE)

![Makaseruが制約付きタスクを委譲、停止、検証する](https://raw.githubusercontent.com/furukawa658/vscode-chat-tools/main/extensions/makaseru/makaseru-workflow.gif)

# Makaseru MCP: 制約付きタスクの委譲と完了検証

Copilotエージェントへ作業を委譲する親が、対象範囲と完了根拠を明示したい場合に使う。Makaseruはタスク契約を登録し、子エージェントの実行または質問、完了報告の検証を同じライフサイクルで扱う。

[English](https://github.com/furukawa658/vscode-chat-tools/blob/main/extensions/makaseru/README.md)

## Quick start

1. `ext install ShunsukeF.makaseru-mcp`でインストールし、Copilot Chatから求められたMCPサーバーを承認する。
2. `Makaseru MCP: Initialize Copilot Agent Rules`を1度実行し、必要な検証コマンドだけを`makaseru.allowedCommands`へ設定する。
3. 親エージェントから`makaseru_dispatch_subtask`を呼び、子へは`childHandoffPrompt`だけを渡す。子は`makaseru_complete_subtask`、親はreview系ツールで完了を確認する。

## タスクの流れ

1. 親が目的、受入条件、許可パス、確認ゲートを`makaseru_dispatch_subtask`へ登録する。
2. 子が`makaseru_accept_subtask`で契約を受け取り、曖昧な点は`makaseru_ask_parent`で停止する。
3. 子が変更ファイル、根拠、前提、各条件の結果を`makaseru_complete_subtask`へ提出する。Makaseruは実際のGit状態と許可範囲を検証する。
4. 必要な場合は親が`makaseru_review_completion`で解決し、`makaseru_collect_report`で記録を取得する。

## コマンドと設定

- VS Codeコマンド: `Makaseru MCP: Show Status`
- VS Codeコマンド: `Makaseru MCP: Initialize Copilot Agent Rules`
- `makaseru.allowedCommands`: 検証ゲートで実行を許すコマンド名のカンマ区切り。既定値は`cargo,npm,bun,pnpm,yarn,dotnet,pytest,python,go,git`である。

## 要件、プライバシー、制限

- VS Code 1.105.0以降、GitHub Copilot ChatのMCPツール承認、信頼済みワークスペースが必要である。
- VS CodeウィンドウごとにMakaseru MCP接続を1つ登録し、タスクIDから対象ワークスペースのDBへ振り分ける。
- マルチルートでは`makaseru_dispatch_subtask`の`workspace`へ絶対パス、一意のフォルダー名、12桁のワークスペースハッシュを指定できる。省略時は先頭ワークスペースを使う。
- タスク状態、範囲、証跡、ステータスはワークスペースごとのローカル保存領域に置く。
- 検証コマンドは`makaseru.allowedCommands`の名前だけ実行できる。任意のコマンド実行を許可する一般シェルではない。
- `parentSecret`は親の文脈に置き、子へ渡さない。子へ渡すのは`childHandoffPrompt`だけにする。資源応答もsecretとhandoff tokenを返さない。
- 完了検証は、申告だけでなく実際のファイル変更と受入条件を照合する。不一致や未解決事項は親レビューへ残る場合がある。

## サポート

[GitHub Issues](https://github.com/furukawa658/vscode-chat-tools/issues)。ライセンス: MIT。
