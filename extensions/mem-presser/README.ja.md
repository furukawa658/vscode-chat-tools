[![Marketplace](https://vsmarketplacebadges.dev/version/ShunsukeF.mem-presser.svg)](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.mem-presser)
[![Installs](https://vsmarketplacebadges.dev/installs/ShunsukeF.mem-presser.svg)](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.mem-presser)
[![License](https://img.shields.io/github/license/furukawa658/vscode-chat-tools)](https://github.com/furukawa658/vscode-chat-tools/blob/main/LICENSE)
![Windows](https://img.shields.io/badge/platform-Windows%2010%2F11-0078D4)

![Mempressorの実測Before、After、再計測](https://raw.githubusercontent.com/furukawa658/vscode-chat-tools/main/extensions/mem-presser/media/readme/mem-presser-demo.gif)

*1回のWindows実測で、現在のVS Codeプロセスツリーの確認、非アクティブページの返却、直後の結果と制約を示す。*

# Mempressor - VS Code向けWindowsメモリトリマー

作業中のVS Codeを閉じたくないWindows開発者向けの拡張機能である。ステータスバーを1回クリックすると、現在のVS CodeプロセスツリーへWindowsのworking set返却を要求し、タブやエディターを再起動せずに非アクティブなページをWindowsへ返す。

[VS Code Marketplaceからインストール](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.mem-presser) · [ソース](https://github.com/furukawa658/vscode-chat-tools/tree/main/extensions/mem-presser) · [問題報告](https://github.com/furukawa658/vscode-chat-tools/issues)

## 10秒で試す

1. WindowsへMempressorをインストールする。
2. ステータスバーのworking set表示を確認する。
3. メモリ表示をクリックする。
4. 実際に解放した量を5秒間表示し、マウスホバーで大きいプロセス上位5件を確認する。

自動圧縮は既定で無効である。まず手動モードで動作を確認する。

## 実測結果

2026年12月24日、Windows 11 Pro、x64、VS Code 1.151.1で計測した。

| 計測項目 | 結果 |
| --- | ---: |
| 選択したVS Codeプロセス | 69 |
| 成功した圧縮 | 63 |
| アクセス拒否 | 6 |
| 実行前working set | 6.88 GiB |
| 実行直後working set | 0.46 GiB |
| 返却と報告された量 | 6.42 GiB |
| 直後の再計測 | 0.66 GiB |

これは1セッションの実測値であり、削減量や体感速度の保証ではない。ネイティブhelperは`EmptyWorkingSet`の呼出後に、成功した同一プロセスを直ちに再計測する。後続の状態取得では、VS Codeや子プロセスがページを再利用している場合、値が増える。

[計測証跡（JSON）](https://raw.githubusercontent.com/furukawa658/vscode-chat-tools/main/extensions/mem-presser/media/readme/mem-presser-measurement.json)

## 主な機能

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

小さな公開Rust helperから、選択したVS Codeプロセスツリーへ`EmptyWorkingSet`を実行する。エディターと子プロセスは停止しない。プロセス名、PID、working set、実行前後、返却量は実測値として返す。

helperは[Rustソース](https://github.com/furukawa658/vscode-chat-tools/tree/main/extensions/mem-presser/rust-core)からビルドする。プロセス終了、Extension Host再起動、タブ終了、JavaScriptヒープ縮小、ウィンドウ再読み込みは行わない。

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

