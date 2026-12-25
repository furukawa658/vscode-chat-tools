[![Marketplace](https://vsmarketplacebadges.dev/version/ShunsukeF.eien.svg)](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.eien) [![Installs](https://vsmarketplacebadges.dev/installs/ShunsukeF.eien.svg)](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.eien) [![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://github.com/furukawa658/vscode-chat-tools/blob/main/LICENSE)

# Eien: Copilotの無人タスクを監視する

Copilotへ任せた処理の停止や承認を常時見張れない開発者向けである。Eienは処理中のまま止まったチャットを再開し、Gitチェックポイントを残し、時間、介入回数、実行ごとの保存済みクレジット上限で止める。

[English](https://github.com/furukawa658/vscode-chat-tools/blob/main/extensions/eien/README.md)

## Quick start

1. `ext install ShunsukeF.eien`でインストールし、必要ならVS Codeを再読み込みする。
2. 信頼済みGitワークスペースを開き、`Eien: Start Overnight Monitoring`を実行する。
3. この実行のクレジット上限を入力し、翌朝`Eien: Open Morning Report`を確認する。手動停止は`Eien: Stop Overnight Monitoring`を使う。

## 要件、プライバシー、サポート

- VS Code 1.96.0以降と、チェックポイント用のGitワークスペースが必要である。
- コマンドは開始、停止、朝報告である。設定は`eien.maxHours`、`eien.idleSeconds`、`eien.maxInterventions`、`eien.autoClickApprovals`である。
- ローカルのCopilot ChatセッションとGit作業状態を読み、チェックポイントには追跡済み・未追跡ファイルが入る。作業ツリーに機密情報を残さない。
- クレジット上限は保存済み`copilotCredits`を読む。GitHubのリアルタイム請求残高ではないため、実行中要求分は保存前に消費されうる。
- [問い合わせと不具合報告](https://github.com/furukawa658/vscode-chat-tools/issues)。ライセンス: MIT。

## できること

| 機能 | 内容 |
| --- | --- |
| 厳格なクレジットサーキットブレーカー | 監視開始時に夜間のAIクレジット予算を入力する。Copilotが保存した `copilotCredits` の増分を15秒ごとに確認し、上限到達で実行中ChatをキャンセルしてEienの介入を停止する |
| 止まったチャットの再開 | 更新が一定時間(既定120秒)止まり、最後のリクエストが処理中のままのときだけ継続指示を送る。完了済みの応答には送らない |
| 質問で止まらない | 質問を `eien-questions.md` へ書いて、他の作業を続けるよう継続指示で求める |
| 巻き戻せる記録 | 開始時をチェックポイント#0にし、介入のたびに `refs/eien/checkpoint` へ作業ツリーを記録する |
| 承認ボタンの任意操作 | 設定を有効にした場合だけ、前面のVS Code窓にある既知の一度限り承認ボタンをOSアクセシビリティAPIで押す。`Allow Always`は押さず、前面窓を特定できない場合や権限がない場合は継続指示へ戻る |
| 上限で自動停止 | 経過時間(既定8時間)と介入回数(既定20回)の上限で止まる |
| 朝の報告 | 開始・介入・チェックポイント・停止の記録を1つのレポートで開ける |

## 使い方

1. 作業を任せたら、コマンドパレットで `Eien: Start Overnight Monitoring` を実行する。
2. その夜に使えるAIクレジット予算を入力する。0より大きい数値が必要で、前回値は入力欄の初期値として表示される。
3. 消費量が予算に達すると、Eienが実行中のChatをキャンセルして自動停止する。継続しないまま朝まで走った場合は `Eien: Open Morning Report` で確認する。
4. 手動で止めるときは `Eien: Stop Overnight Monitoring` を実行する。

## 安全のために

- 作業ブランチと通常のインデックスには触れず、一時インデックスと専用の `refs/eien/checkpoint` 履歴だけを使う。
- `.git/index.lock` がある間はチェックポイントを作らない。開始時の基準点から、実行前の状態へ戻せる。
- サーキットブレーカーは、各ローカルChatセッションへCopilotが保存するAIクレジット値を読む。GitHubの請求残高は読まない。実行中リクエストの値が保存されるまでに、そのリクエスト分のクレジットを消費することがある。
- 上限到達時は実行中のChatをキャンセルし、Eienのタイマーを停止する。承認ボタンのフォールバックと継続指示の直前にも停止状態を再確認する。
- 承認ボタンの操作は既定で無効。OSのアクセシビリティ操作を許容する場合だけ `eien.autoClickApprovals` を有効にする。検索対象は前面のVS Code窓だけで、`Allow Always`は押さない。
- チェックポイント#0を開いているGitワークスペース全件で作成できた場合だけ監視を開始する。失敗時はタイマーを開始しない。
- 手動停止を含め、停止理由、保存済みクレジット消費量、介入回数を朝の報告へ記録する。
- GPG署名を無効にした `commit-tree` を使い、署名確認やGitフックで停止しないようにする。
- チェックポイントには未追跡ファイルも入る。認証情報を作業ツリーに置かないこと。

## 知っておくこと

- Copilot Chatが公開していない保存形式を読む。読めない場合は開始せず、実行中なら停止する。
- 動作確認: VS Code 1.147、Copilot Chat 0.75。

## 設定

| 設定 | 既定値 | 内容 |
| --- | --- | --- |
| `eien.idleSeconds` | 120 | 更新が止まったとみなす秒数 |
| `eien.maxHours` | 8 | 最大稼働時間 |
| `eien.maxInterventions` | 20 | 最大介入回数 |
| `eien.autoClickApprovals` | `false` | 既知の承認ボタンをOSのアクセシビリティAPIで押し、押せない場合は継続指示へ戻る |

厳格なサーキットブレーカーの予算は、前夜の上限を無言で再利用しないよう実行ごとに入力する。

## 承認ボタン操作の準備

| OS | 必要な準備 |
| --- | --- |
| 共通 | VS Codeの `editor.accessibilitySupport` を `on` にする |
| Windows | 追加設定は不要。PowerShell UI Automationを使う |
| macOS | システム設定のプライバシーとセキュリティから、Visual Studio Codeのアクセシビリティを許可する |
| Linux | `python3-pyatspi` と `gir1.2-atspi-2.0` を入れる。Waylandでアクセスが止まる場合は `code --ozone-platform=x11` でVS Codeを起動する |

## 関連する拡張機能

- [Tsugi](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.tsugi): 長くなったチャットを新しいチャットへ引き継ぐ
- [Ne](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.ne-memory): 繰り返した修正指示をルール化する
- 3つまとめて入れる: [Pack](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.vscode-chat-tools-pack)

不具合・要望は [GitHub](https://github.com/furukawa658/vscode-chat-tools/issues) へ。