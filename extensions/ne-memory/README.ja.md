[![Marketplace](https://img.shields.io/visual-studio-marketplace/v/ShunsukeF.ne-memory?label=Marketplace)](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.ne-memory) [![Installs](https://img.shields.io/visual-studio-marketplace/i/ShunsukeF.ne-memory)](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.ne-memory) [![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://github.com/furukawa658/vscode-chat-tools/blob/main/LICENSE)

# Ne: 繰り返す修正指示を再利用できるルールにする

複数チャットで同じ指示を何度も書くCopilot利用者向けである。Neは繰り返し修正を見つけ、実行可能なルール案を作り、確認、編集、統合、登録、取り消しを可能にする。

[English](https://github.com/furukawa658/vscode-chat-tools/blob/main/extensions/ne-memory/README.md)

## Quick start

1. `ext install ShunsukeF.ne-memory`でインストールし、必要ならVS Codeを再読み込みする。
2. 信頼済みワークスペースを開き、`Ne: Measure Repeated Corrections`を実行する。
3. `Ne: Analyze Corrections and Save a Rule`を実行し、モデル送信とルール登録を確認する。

## 要件、プライバシー、サポート

- VS Code 1.96.0以降が必要である。
- コマンドは`Ne: Measure Repeated Corrections`、`Ne: Analyze Corrections and Save a Rule`、`Ne: Undo a Saved Rule`である。旧`ne.scope`は互換用で、新規設定は`ne.scanAllWorkspaces`を使う。
- ローカルのチャット保存ファイルを走査する。選んだ修正例は確認後にだけVS Codeの言語モデルへ送る。
- ルールは全体メモリまたは最初のワークスペースの`.github/copilot-instructions.md`へ書き、Neが登録した範囲だけ取り消せる。
- [問い合わせと不具合報告](https://github.com/furukawa658/vscode-chat-tools/issues)。ライセンス: MIT。

## コマンド

| コマンド | 内容 |
| --- | --- |
| `Ne: 修正指示の検出数を測る` | 直近20件のチャットから、修正指示の件数と割合を表示する。モデルは使わない |
| `Ne: 修正指示を分析してルール登録` | 修正パターンからルール案を作り、確認後だけ登録する |
| `Ne: 登録したルールを取り消す` | 登録履歴から選んで取り消す |

## 使い方

1. 最初に件数の測定コマンドを実行し、どれくらい言い直しているかを見る。
2. 分析コマンドを実行する。Neは確認後に例を選択中の言語モデルへ送り、5秒の登録通知を出す。
3. 時間が過ぎたら自動登録する。見直す場合は `Review, edit, and register` を選び、構造化したMarkdownの確認画面を開く。
4. 取り消す場合は `Ignore` を選ぶ。確認画面のCodeLensでは、確定、取り消し、登録範囲の切替、統合先の選択ができる。

## 送信と書き込み

- 修正指示の本文と構造化した応答情報は、確認後だけVS Codeで選択中の言語モデルへ送る。
- Neは繰り返された表面的な指示と根本原因を分け、実行可能なルールを要求する。不正な提案や情報不足の提案は登録しない。
- 既定では現在のワークスペースだけを走査する。`ne.scanAllWorkspaces` を有効にすると、ローカルの他のワークスペースも走査する。
- 全体ルールは `globalStorage/github.copilot-chat/memory-tool/memories/user-preferences.instructions.md` へ書く。
- ワークスペースルールは、最初のワークスペースフォルダーにある `.github/copilot-instructions.md` へ書く。
- `Ignore` と確認画面での取り消しは、Neが登録した対象ルールだけを削除する。その後の無関係な編集は残る。

## 知っておくこと

- Copilot Chat内部のチャット保存形式とメモリの保存場所に依存する。構成が変わると動かなくなる可能性がある。
- 修正指示は、少数の判定語で見つけるため、見逃しや誤検出がありうる。測定コマンドで検出率を確認できる。
- 同じチャット内で繰り返しただけでは提案しない。`ne.minimumSessions` で指定した数の異なるセッションに出た修正だけを対象にする。
- 確認画面で保存範囲を切り替えると、選んでいた統合先を解除する。異なる範囲のルールを誤って混ぜないためである。
- 動作確認: VS Code 1.147、Copilot Chat 0.75。

## 設定

| 設定 | 既定値 | 内容 |
| --- | --- | --- |
| `ne.scanAllWorkspaces` | `false` | ローカルの全ワークスペースを走査する |
| `ne.minimumSessions` | 2 | 繰り返しとみなすために必要な異なるセッション数 |
| `ne.maxSessions` | 100 | 調べる直近セッションファイルの上限 |
| `ne.defaultScope` | `Global` | 最初の登録先。`Global` または `Workspace` |
| `ne.autoRegisterSeconds` | 5 | 自動登録までの待ち時間 |

## 関連する拡張機能

- [Zuma MCP](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.inazuma-pwsh): 巨大なビルド・テストログを、必要な失敗箇所と診断だけに絞る
- [Tsugi](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.tsugi): 長くなったチャットを新しいチャットへ引き継ぐ
- [Eien](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.eien): 夜間に止まったチャットを再開させる
- 3つまとめて入れる: [Pack](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.vscode-chat-tools-pack)

不具合・要望は [GitHub](https://github.com/furukawa658/vscode-chat-tools/issues) へ。