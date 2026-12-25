[![Marketplace](https://vsmarketplacebadges.dev/version/ShunsukeF.vscode-chat-tools-pack.svg)](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.vscode-chat-tools-pack) [![Installs](https://vsmarketplacebadges.dev/installs/ShunsukeF.vscode-chat-tools-pack.svg)](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.vscode-chat-tools-pack) [![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://github.com/furukawa658/vscode-chat-tools/blob/main/LICENSE)

# Copilot Chat Power Pack

Copilot Chatの補助拡張をまとめて導入したい利用者向けである。文脈引継ぎ、夜間監視、ルール化、委譲、テスト、コードナビゲーション、日本語ビジネス文書の診断、Skill生成の9拡張を入れる。

[English](https://github.com/furukawa658/vscode-chat-tools/blob/main/extensions/pack/README.md)

> デモ素材: Pack単体のワークフローGIFは未公開である。

## Quick start

1. `ext install ShunsukeF.vscode-chat-tools-pack`でインストールし、必要ならVS Codeを再読み込みする。
2. 信頼済みワークスペースを開き、ステータスバーの`CHAT LIFECYCLE`または`Copilot Tools: Open Chat Lifecycle`を実行する。
3. 引き継ぐ場合はTsugi、停止した処理を再開する場合はNightCap、繰り返した指示をルール化する場合はNeを選ぶ。

## 要件、プライバシー、サポート

- VS Code 1.105.0以降が必要である。
- PackはTsugi、NightCap、Neへ処理を委譲するランチャーを提供する。要件と設定は同梱各拡張に従う。
- Packランチャー自体はチャットやファイルを読まず、入力を外部へ送らない。プライバシーは各同梱拡張のREADMEに記載する。
- [問い合わせと不具合報告](https://github.com/furukawa658/vscode-chat-tools/issues)。ライセンス: MIT。

| 拡張機能 | こんな場面で使う |
| --- | --- |
| [Tsugi](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.tsugi) | チャットが長くて重い。作業内容を新しいチャットへ引き継ぐ |
| [NightCap（旧称Eien）](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.eien) | 夜間に処理が止まる。チャットを再開し、Gitのチェックポイントを残す |
| [Ne](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.ne-memory) | 同じ修正指示が戻ってくる。一度確認して再利用できるルールにする |
| TaskGate | 軽量エージェントへ限定タスクを渡す。不明点は親へ戻し、完了根拠を検証する |
| [Agent Guardians](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.shintoghi) | 秘密ファイル読取り、破壊的コマンド、反復失敗を停止し、5つのMCP Guardを提供する |
| Yubisashi | TypeScriptとZodの境界値を式から算出し、対象テストのひな形を作る |
| RepoMap MCP | コードベース全体を読む前に地図・節約推定を返し、影響を確認して安全な変更を支援する |
| JA Biz Lint | 日本語ビジネス文書の読みづらさをローカル診断し、MCPへ修正候補を返す |
| Waza | 選んだ作業記録とGit差分から、検証済みのAgent Skillを作る |

必要な拡張機能だけ個別に入れることもできる。各ページでセットアップ、プライバシー、設定を確認できる。

ソースと不具合報告は [GitHub](https://github.com/furukawa658/vscode-chat-tools) にある。ライセンス: MIT。
