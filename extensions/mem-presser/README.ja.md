# Mempressor - VS Code向けWindowsメモリ・RAM最適化

[![Marketplace](https://img.shields.io/visual-studio-marketplace/v/ShunsukeF.mem-presser)](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.mem-presser)
[![Installs](https://img.shields.io/visual-studio-marketplace/i/ShunsukeF.mem-presser)](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.mem-presser)
[![License](https://img.shields.io/github/license/furukawa658/vscode-chat-tools)](https://github.com/furukawa658/vscode-chat-tools/blob/main/LICENSE)

タブやワークスペースを閉じず、VS Codeを再起動せずに、Windowsの常駐メモリ圧力をワンクリックで下げる。

言語サーバーがRAMを使い続け、長時間利用後のVS Codeが重くなったときに使う。デバッグ状態、ターミナル、開いているファイルを維持したまま、Windowsへ非アクティブなページの返却を要求する。

## 10秒で試す

1. WindowsへMempressorをインストールする。
2. ステータスバーのworking set表示を確認する。
3. メモリ表示をクリックする。
4. 実際に解放した量を5秒間表示し、マウスホバーで大きいプロセス上位5件を確認する。

自動圧縮は既定で無効である。まず手動モードで動作を確認する。

## 0.1.4で追加した機能

- **解放結果の強調表示**: Windowsが実際に返却した量をステータスバーへ表示
- **プロセス内訳**: working setが大きいプロセスを最大5件表示
- **Smart Idle**: エディター選択、文書、ターミナルに活動がない時間が続いた場合だけ圧縮
- **安全な既定値**: 自動処理はすべて無効で、クールダウンを共有

解放量はVS Codeの利用状況とWindowsのメモリ管理に依存する。固定量の解放を保証しない。

## モード

| モード | 既定 | 用途 |
| --- | --- | --- |
| 手動 | 有効 | 重くなったときにステータスバーをクリック |
| しきい値 | 無効 | `mempressor.autoCompressThresholdMb` 到達時に圧縮 |
| 非フォーカス | 無効 | `mempressor.blurDelaySeconds` の間フォーカスがない場合に圧縮 |
| Smart Idle | 無効 | `mempressor.idleDelaySeconds` の間エディター活動がない場合に圧縮 |

## 動作

小さなWindowsネイティブヘルパーから、選択したVS Codeプロセスツリーへ `EmptyWorkingSet` を実行する。エディターと子プロセスは停止しない。プロセス名、PID、working set、実行前後、解放量は実測値として返す。

プロセス終了、Extension Host再起動、タブ終了、JavaScriptヒープ縮小、ウィンドウ再読み込みは行わない。

## コマンド

- `Mempressor: Compress VS Code Working Set`: 直ちに実測して圧縮
- `Mempressor: Refresh Memory Status`: ステータスとプロセス内訳を更新
- `Mempressor: Show Status Log`: 実行結果とエラーをOutputへ表示

## 設定

| 設定 | 既定 | 内容 |
| --- | --- | --- |
| `mempressor.enabled` | `true` | 監視とworking set操作を有効化 |
| `mempressor.scope` | `currentWindow` | 現在ウィンドウ。`all` は必要な場合だけ指定 |
| `mempressor.pollingIntervalSeconds` | `15` | 表示更新間隔。最小5秒 |
| `mempressor.autoCompressThresholdMb` | `0` | しきい値。0で無効 |
| `mempressor.trimOnWindowBlur` | `false` | 非フォーカス時の圧縮 |
| `mempressor.blurDelaySeconds` | `3` | 非フォーカス待機時間 |
| `mempressor.trimOnIdle` | `false` | Smart Idleを有効化 |
| `mempressor.idleDelaySeconds` | `180` | Smart Idle待機時間。最小30秒 |
| `mempressor.cooldownSeconds` | `300` | 自動処理間の待機時間 |
| `mempressor.showNotifications` | `true` | 自動処理の結果とエラー通知 |

## 重要なトレードオフ

Windowsは必要時に返却済みページを再び読み込む。頻繁または過度な圧縮はページフォールトを増やし、一時的な停止を招く場合がある。アイドル時間、ポーリング、クールダウンは長めに設定する。停止が気になる場合は自動処理を無効化し、手動実行へ戻す。

## 要件

- Windows 10またはWindows 11
- x64またはarm64版VS Code

macOS、Linux、Remote Workspace、WSL Extension Hostは対象外である。

## プライバシー

Mempressorはローカルでのみ動作し、データを外部送信しない。VS CodeプロセスツリーのPID、親PID、実行ファイル名、working setだけを読み取る。ソースコード、文書内容、コマンドライン、環境変数、ネットワーク活動は読み取らない。

