[![Marketplace](https://vsmarketplacebadges.dev/version/ShunsukeF.vscode-chat-tools-pack.svg)](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.vscode-chat-tools-pack) [![Installs](https://vsmarketplacebadges.dev/installs/ShunsukeF.vscode-chat-tools-pack.svg)](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.vscode-chat-tools-pack) [![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://github.com/furukawa658/vscode-chat-tools/blob/main/LICENSE)

# Copilot Chat Power Pack

Copilot Chatの補助拡張をまとめて導入したい利用者向けである。文脈引継ぎ、夜間監視、ルール化、委譲、レビュー、テスト、Zodスキーマ診断、コードナビゲーション、日本語ビジネス文書の診断、Skill生成の10拡張を入れる。

[English](https://github.com/furukawa658/vscode-chat-tools/blob/main/extensions/pack/README.md)

> デモ素材: Pack単体のワークフローGIFは未公開である。

## Quick start

1. `ext install ShunsukeF.vscode-chat-tools-pack`でインストールし、必要ならVS Codeを再読み込みする。
2. 信頼済みワークスペースを開き、同梱10拡張が有効になったことを確認する。
3. 各拡張のコマンドまたはビューを使い、設定・無効化を個別に行う。

## 要件、プライバシー、サポート

- VS Code 1.105.0以降が必要である。
- Pack自体はコマンドと設定を提供しない。要件と設定は同梱各拡張に従う。
- Packは実行コードとデータ処理を持たない。プライバシーは各同梱拡張のREADMEに記載する。
- [問い合わせと不具合報告](https://github.com/furukawa658/vscode-chat-tools/issues)。ライセンス: MIT。

| 拡張機能 | こんな場面で使う |
| --- | --- |
| [Tsugi](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.tsugi) | チャットが長くて重い。作業内容を新しいチャットへ引き継ぐ |
| [Eien](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.eien) | 夜間に処理が止まる。チャットを再開し、Gitのチェックポイントを残す |
| [Ne](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.ne-memory) | 同じ修正指示が戻ってくる。一度確認して再利用できるルールにする |
| Makaseru MCP | 軽量エージェントへ限定タスクを渡す。不明点は親へ戻し、完了根拠を検証する |
| Agent Guardians | 秘密情報、コード構造、コンテキスト、推論、意思決定を5つのGuardで保護する |
| Yubisashi | TypeScriptとZodの境界値を式から算出し、対象テストのひな形を作る |
| ZOD-X-RAY | Zodスキーマを診断し、修復候補、境界値、LLM向けJSON Schema、依存スライスを返す |
| RepoMap MCP | コードベース全体を読む前に地図・節約推定を返し、影響を確認して安全な変更を支援する |
| JA Biz Lint | 日本語ビジネス文書の読みづらさをローカル診断し、MCPへ修正候補を返す |
| Waza | 選んだ作業記録とGit差分から、検証済みのAgent Skillを作る |

必要な拡張機能だけ個別に入れることもできる。各ページでセットアップ、プライバシー、設定を確認できる。

ソースと不具合報告は [GitHub](https://github.com/furukawa658/vscode-chat-tools) にある。ライセンス: MIT。
