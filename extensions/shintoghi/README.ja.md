[![Marketplace](https://vsmarketplacebadges.dev/version/ShunsukeF.shintoghi.svg)](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.shintoghi) [![Installs](https://vsmarketplacebadges.dev/installs/ShunsukeF.shintoghi.svg)](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.shintoghi) [![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://github.com/furukawa658/vscode-chat-tools/blob/main/LICENSE)

# AGENT GUARD - Shintoghi

AIコーディングエージェント向けの構造検査、コンテキスト圧縮、推論ループ検出、複数モデル審議を、1つの拡張機能へ統合した。新規利用者がインストールする拡張機能は `ShunsukeF.shintoghi` だけでよい。

[English](https://github.com/furukawa658/vscode-chat-tools/blob/main/extensions/shintoghi/README.md)

## Quick start

1. Marketplaceから `ext install ShunsukeF.shintoghi` を実行する
2. ワークスペースを信頼し、MCPサーバーとツール呼出しを承認する
3. 既存のShintoghiコマンドを使うか、同じ拡張機能が提供するContextTrim、THINK-X-RAY、Hyogiを呼び出す

## 1つの拡張機能にまとめた4機能

- **Shintoghi:** 変更コードを兄弟実装と比較し、決定論的な構造判定と参照ファイルを返す
- **ContextTrim:** ログ・ファイル読取を絞り、作業アンカーを保持し、同じコマンド失敗を遮断する
- **THINK-X-RAY:** 仮説、編集、実行、範囲逸脱、チェックポイントをローカル台帳へ記録する
- **Hyogi:** 修正が繰り返し失敗した場合や設計分岐で、Architect・Critic・Facilitatorの評議を1回行う

既存のShintoghi設定、コマンド、MCP provider ID、Marketplace ID `ShunsukeF.shintoghi` は変更しない。

## 移行

AGENT GUARD PACKは廃止した。新規導入は `ShunsukeF.shintoghi` だけを使う。

ContextTrim、THINK-X-RAY、Hyogiを個別にインストール済みの場合、該当する統合moduleは二重登録を避けるため起動しない。移行案内に従って個別拡張機能を削除すると、Shintoghi内の同名設定とtoolへ切り替わる。

## 構造ガードのクイックスタート

1. 対象ファイルを保存するか、`Shintoghi: Scan Current File` を実行する
2. Problems項目と参照ファイルを確認する
3. 判定に従って揃える、棄権する、継続する。構造的な外れ値は実行時の誤りを証明するものではない

## 使う場面

- AIが生成したファイルは型検査を通るが、同じフォルダーの実装と構造が明らかに異なる
- コーディングエージェントが、失敗した修正の繰り返しや複数候補の比較前に、機械可読な判定を必要とする
- レビュー担当者が主観的な書き直しではなく、具体的な参照ファイルから確認を始めたい

## 得られる結果

- ローカルで完結する決定論的な外れ値判定と最近傍の参照ファイル
- 未変更の外れ値へ同じ検査を繰り返さないループガード
- フックやレポートに使える固定JSONと、AIエージェントが直接呼べるMCPツール
- 構造的な外れ値を確認した後だけ使う、任意のCopilot説明

## 要件、プライバシー、サポート

- VS Code 1.105.0以降と、対応OS・アーキテクチャの同梱ネイティブバイナリが必要である
- コマンドは現在ファイル、ワークスペース、直近JSONコピー、自動走査切替である
- 決定論的な走査はローカルで完結する。`shintoghi.enableSubagentExplanation`を明示的に有効にした外れ値だけ、VS CodeのCopilot言語モデルへファイルを送る
- `minReferenceFiles`未満や入力上限外など、判定材料が不足する場合は推測せず棄権する
- 構造的な外れ値は比較の根拠であり、実行時の誤りを示す証明ではない。要件と関連テストで確認する
- [問い合わせと不具合報告](https://github.com/furukawa658/vscode-chat-tools/issues)。ライセンス: MIT

## 3段階の検証

1. VS Codeの既存診断を確認し、Language Serverのエラーがある場合はRust解析もモデル呼び出しも行わない
2. 純Rustコアが、BLAKE3による256次元Feature Hashing、低ランクSVD残差、leave-one-out共形予測を実行し、最近傍の参照ファイルを返す
3. `shintoghi.enableSubagentExplanation`が有効な場合だけ、外れ値に限定してCopilotモデルへ差分の説明を依頼する

2段階目までは端末内で完結する。任意の3段階目で初めて、対象ファイルと参照ファイルを言語モデルへ渡す。

Shintoghiの警告は「誤りの確定」ではなく、**構造的外れ値**である。参照ファイルと要件を確認してからコードを直す。

## VS Codeでの利用

- 保存時に対象ファイルを自動検査する
- 外れ値と参照ファイルをProblemsパネルへ表示する
- 残差と累計の検出・修正件数をステータスバーへ表示する
- BLAKE3の内容ハッシュで、同一内容の反復をループガードする
- 件数上限付きでワークスペースを一括走査する
- 外れ値から正常へ戻ったとき、残差の変化を通知する

| コマンド | 動作 |
| --- | --- |
| `Shintoghi: Scan Current File` | アクティブな対象ファイルを検査する |
| `Shintoghi: Scan Workspace` | 件数上限付きでワークスペースを検査する |
| `Shintoghi: Copy Last Verdict JSON` | アクティブファイルの直近判定をコピーする |
| `Shintoghi: Toggle Automatic Scanning` | 保存時検査を有効・無効にする |

## CLIとMCP

MarketplaceではWindows x64、macOS x64/arm64、Linux x64/arm64ごとのVSIXを公開する。各VSIXには対象プラットフォームのネイティブruntimeだけを含める。

```text
shintoghi check-file path/to/update.ts
shintoghi verify path/to/update.ts
shintoghi scan path/to/folder
shintoghi mcp
```

`check-file`は初回の外れ値で終了コード`2`を返し、同じ内容の再検査は終了コード`0`で通す。判定結果は固定JSONとして出力する。

MCPサーバーは次の2ツールを公開する。

- `verify_file`: 単一ファイルの構造判定と次の行動を返す
- `verify_and_rank_candidates`: SVD残差の報酬とUCB1履歴で複数候補へ順位を付ける

## 判定JSON

```json
{
  "verdict": "outlier",
  "action": "READ_REFERENCE_AND_ALIGN",
  "file": "src/screens/update.ts",
  "reference": "src/screens/create.ts",
  "reference_count": 3,
  "residual": 0.18,
  "threshold": 0.08,
  "p_value": 0.2,
  "alpha": 0.05,
  "content_hash": "...",
  "loop_guard": "blocked-once"
}
```

## 設定

| 設定 | 既定値 | 内容 |
| --- | --- | --- |
| `shintoghi.enabled` | `true` | 保存時検査を有効にする |
| `shintoghi.targetExtensions` | `ts`, `tsx`, `cs`, `rs`, `py`, `go` | 比較対象の拡張子 |
| `shintoghi.minReferenceFiles` | `3` | 判定前に必要な兄弟ファイル数 |
| `shintoghi.alpha` | `0.05` | 共形予測の有意水準 |
| `shintoghi.rankK` | `3` | SVD参照部分空間のランク |
| `shintoghi.enableSubagentExplanation` | `false` | 外れ値だけをCopilotモデルへ説明させる |
| `shintoghi.maxReferenceFiles` | `40` | 1回の検査で読む兄弟ファイル数 |
| `shintoghi.maxFileBytes` | `200000` | 兄弟ファイル1件の最大読込バイト数 |
| `shintoghi.maxFolderScanFiles` | `200` | ワークスペース検査の最大件数 |

兄弟ファイルが足りない場合は推測せず棄権する。共形p値は基準ファイルの件数と代表性に依存し、「コードが正しい確率」ではない。

問い合わせ: [GitHub](https://github.com/furukawa658/vscode-chat-tools). License: MIT.
