[![Marketplace](https://img.shields.io/visual-studio-marketplace/v/ShunsukeF.shintoghi?label=Marketplace)](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.shintoghi) [![Installs](https://img.shields.io/visual-studio-marketplace/i/ShunsukeF.shintoghi)](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.shintoghi) [![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://github.com/furukawa658/vscode-chat-tools/blob/main/LICENSE)

# Shintoghi: 構造が浮いたAI生成コードを見つける

型検査を通るが同一フォルダーの実装構造から外れたコードをレビューする開発者向けである。Shintoghiは兄弟ファイルとの相対的な外れ値を示し、実行時の正しさを断定しない。

[English](https://github.com/furukawa658/vscode-chat-tools/blob/main/extensions/shintoghi/README.md)

> デモ素材: ShintoghiのワークフローGIFは未公開である。

## Quick start

1. `ext install ShunsukeF.shintoghi`でインストールし、必要ならVS Codeを再読み込みする。
2. ワークスペースで対象ファイルを保存するか、`Shintoghi: Scan Current File`を実行する。
3. Problems項目と参照候補を確認し、広い監査が必要な場合だけ`Shintoghi: Scan Workspace`を実行する。

## 要件、プライバシー、サポート

- VS Code 1.105.0以降と、対応OS・アーキテクチャの同梱ネイティブバイナリが必要である。
- コマンドは現在ファイル、ワークスペース、直近JSONコピー、自動走査切替である。
- 決定論的な走査はローカルで完結する。`shintoghi.enableSubagentExplanation`を有効にした外れ値だけ、VS CodeのCopilot言語モデルへファイルを送る。
- `minReferenceFiles`未満など判定材料が不足する場合は棄権する。
- [問い合わせと不具合報告](https://github.com/furukawa658/vscode-chat-tools/issues)。ライセンス: MIT。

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

VSIXにはWindows x64、macOS x64/arm64、Linux x64/arm64のネイティブバイナリを含める。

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
