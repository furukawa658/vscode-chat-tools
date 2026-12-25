[![Marketplace](https://vsmarketplacebadges.dev/version/ShunsukeF.eien.svg)](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.eien) [![Installs](https://vsmarketplacebadges.dev/installs/ShunsukeF.eien.svg)](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.eien) [![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://github.com/furukawa658/vscode-chat-tools/blob/main/LICENSE)

![NightCapで実行開始、停止中チャットの再開、朝の報告を確認するデモ](https://raw.githubusercontent.com/furukawa658/vscode-chat-tools/main/extensions/eien/media/readme/eien-demo.gif)

実行ごとの予算とチェックポイントを使う夜間作業を、18秒で確認できる。

# NightCap: Copilotの無人タスクを監視する

NightCap（旧称Eien）は、処理中のまま止まったCopilot Chatを再開し、実行ごとのクレジット上限と停止条件を守る。

承認や停止を常に監視できない開発者向けである。NightCapは巻き戻せるGitチェックポイントを残し、停止理由、消費量、介入数を朝の報告へまとめる。

[English](https://github.com/furukawa658/vscode-chat-tools/blob/main/extensions/eien/README.md)

## Quick start

1. `ext install ShunsukeF.eien` でインストールし、必要ならVS Codeを再読み込みする。
2. 信頼済みGitワークスペースで `NightCap: Start Overnight Monitoring` を実行し、この実行のクレジット上限を入力する。
3. 朝に `NightCap: Open Morning Report` で結果を確認する。途中停止は `NightCap: Stop Overnight Monitoring` を使う。

## 導入前と導入後

| NightCapなし | NightCapあり |
| --- | --- |
| 処理中のまま更新が止まり、再開に気付けないことがある | 処理中の停止だけを確認して継続指示を送る |
| 朝までの作業状態を後から戻せないことがある | 開始時と介入時を専用refへ記録する |
| 消費量と停止条件が分かりにくい | 実行ごとの予算、時間、介入数で止める |
| 夜間の経過をChatとGit履歴から再構成する | 朝の報告に停止理由、消費量、介入数、チェックポイントをまとめる |

## できること

| 機能 | 内容 |
| --- | --- |
| 厳格なクレジット上限 | 保存済み `copilotCredits` の増分を15秒ごとに確認し、入力した実行予算へ到達したらChatをキャンセルする |
| 停止した処理の再開 | 最後の要求が処理中で、一定時間更新がない場合だけ継続指示を送る。完了済み応答には送らず、判断できない質問は `eien-questions.md` へ書いて他の作業を続けさせる |
| 巻き戻せる記録 | 開始状態をチェックポイント#0にし、介入状態を `refs/eien/checkpoint` へ保存する。作業ブランチと通常indexは変えない |
| 承認ボタンの任意操作 | 明示的に有効化した場合だけ、前面のVS Code窓にある一度限りの承認を操作する。`Allow Always` は押さない |
| 自動停止と手動停止 | 時間、介入回数、実行クレジット予算、手動停止で終了し、最後のチェックポイントを残す |
| ローカル実行記録 | 停止理由コード、保存済みクレジット消費量、介入数、checkpoint数をNightCapのglobal storage配下`runs`へ保存する |
| 保護付き復元 | 通常indexを変えず、秘密候補を上書きせず、追加ファイルを削除せずに保存対象だけを復元する |
| 朝の報告 | 開始、介入、チェックポイント、停止の記録を1つのローカルファイルで開く |

## 信頼性と制限

- Marketplace ID、コマンドID、`eien.*` 設定、`refs/eien/checkpoint` は互換性のため維持する。公開名だけをNightCapへ変更した。
- 一時indexを使い、通常indexと現在の作業ブランチは変更しない。
- チェックポイント#0を開いているGitワークスペース全件で作成できた場合だけ監視を開始する。`.git/index.lock` があれば開始しない。
- 0.4.1以降のcheckpointでは、`.env`、credential、secret、秘密鍵、証明書、認証ストアなどをステージ済み・未追跡を含めて除外する。`.env.example` は保存する。
- 復元も同じ秘密候補の除外を使う。通常indexを変えず、除外対象を上書きせず、checkpointにない追加ファイルを削除しない。
- 0.4.0以前のcheckpoint履歴には秘密候補が残り得る。共有前に`refs/eien/checkpoint`を確認し、漏洩した認証情報をローテーションする。ローカルrefは`git update-ref -d refs/eien/checkpoint`で削除し、reflog、clone、backup、保存期限を確認してから未到達オブジェクトを整理する。
- linked worktreeごとに`refs/worktree/eien/checkpoint`へ保存し、互換用の`refs/eien/checkpoint`も更新する。複数窓ではref更新時に旧値を指定し、古い窓は新しいcheckpointを上書きしない。
- クレジット上限はローカルに保存された `copilotCredits` を読む。GitHubのリアルタイム請求残高ではない。実行中要求分は保存前に消費されうる。
- Copilot Chatの保存形式は公開仕様ではない。読めない場合は監視を開始せず、実行中なら停止する。
- 承認ボタン操作は既定で無効で、有効化時はOSのアクセシビリティ権限が必要である。

## コマンドと設定

| コマンド | 用途 |
| --- | --- |
| `NightCap: Start Overnight Monitoring` | 実行ごとのクレジット上限を入力して監視を開始する |
| `NightCap: Stop Overnight Monitoring` | 実行を止め、最後のcheckpointと集計を記録する |
| `NightCap: Open Morning Report` | ローカルの朝の報告を開く |
| `NightCap: Copy Last Run Summary` | 直近の完了記録から秘密を含まない要約をコピーする |
| `NightCap: Report Compatibility` | 数値集計と停止理由コードを入れたIssue Formを開く |
| `NightCap: Review on Marketplace` | Marketplaceのレビュー画面を開く |
| `NightCap: Restore Last Checkpoint` | 秘密候補と追加ファイルに触れず保存対象を復元する |

| 設定 | 既定値 | 内容 |
| --- | --- | --- |
| `eien.idleSeconds` | 120 | 処理中のまま更新がない状態を停止とみなす秒数 |
| `eien.maxHours` | 8 | 最大実行時間 |
| `eien.maxInterventions` | 20 | 最大介入回数 |
| `eien.autoClickApprovals` | `false` | OSアクセシビリティAPIで既知の承認を操作し、操作できない場合は継続指示へ戻す |

## 承認ボタン操作の準備

| OS | 必要な準備 |
| --- | --- |
| 共通 | VS Codeの `editor.accessibilitySupport` を `on` にする |
| Windows | 追加設定は不要。PowerShell UI Automationを使う |
| macOS | システム設定でVisual Studio Codeのアクセシビリティを許可する |
| Linux | `python3-pyatspi` と `gir1.2-atspi-2.0` を入れる。Waylandで拒否される場合は `code --ozone-platform=x11` で起動する |

## 関連する拡張機能

- [Tsugi](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.tsugi): 長いチャットを新しいチャットへ引き継ぐ
- [Ne](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.ne-memory): 繰り返した修正指示を再利用できるルールへする
- [Copilot Chat Power Pack](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.vscode-chat-tools-pack): 9拡張をまとめて導入する

## 問い合わせ

- [NightCapを評価・レビューする](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.eien&ssr=false#review-details)
- [互換性の問題を報告する](https://github.com/furukawa658/vscode-chat-tools/issues/new?template=nightcap-compatibility.yml)
- [リポジトリ](https://github.com/furukawa658/vscode-chat-tools)
- [変更履歴](https://github.com/furukawa658/vscode-chat-tools/blob/main/extensions/eien/CHANGELOG.md)
- ライセンス: MIT
