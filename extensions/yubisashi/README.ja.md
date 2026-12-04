[![Marketplace](https://img.shields.io/visual-studio-marketplace/v/ShunsukeF.yubisashi?label=Marketplace)](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.yubisashi) [![Installs](https://img.shields.io/visual-studio-marketplace/i/ShunsukeF.yubisashi)](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.yubisashi) [![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://github.com/furukawa658/vscode-chat-tools/blob/main/LICENSE)

# Yubisashi: 境界カバレッジと契約ドリフトを確認する

TypeScript、Zod、OpenAPI、C#、DB制約をまたぐ境界テストを確認する開発者向けである。Yubisashiは正確な候補値を抽出し、既存テストとのカバレッジ、4層の差分、冗長候補を診断する。

[English](https://github.com/furukawa658/vscode-chat-tools/blob/main/extensions/yubisashi/README.md)

> デモ素材: YubisashiのワークフローGIFは未公開である。

## Quick start

1. `ext install ShunsukeF.yubisashi`でインストールし、必要ならVS Codeを再読み込みする。
2. TypeScript/ZodまたはC#を含む信頼済みワークスペースで`Yubisashi: Scan Boundary Values`を実行する。
3. 未検証値を確認し、必要に応じて`Yubisashi: Verify 4-Tier Contract Drift`または`Yubisashi: Run Focused Vitest/xUnit`を実行する。

## 要件、プライバシー、サポート

- VS Code 1.105.0以降が必要である。限定テストはプロジェクトのVitestまたはxUnit実行環境を使う。
- コマンドは境界走査、カバレッジ再走査、4層差分、Vitest/xUnit限定実行である。
- 解析とMCPツールはローカルの読み取り専用である。限定実行は全体スイートへフォールバックしない。
- 未対応式、解決できない参照、独自validator、複雑な方言は推測せず除外する。冗長化診断はファイルを消さない。
- [問い合わせと不具合報告](https://github.com/furukawa658/vscode-chat-tools/issues)。ライセンス: MIT。

[English README](https://github.com/furukawa658/vscode-chat-tools/blob/main/extensions/yubisashi/README.md)

## 主な処理

1. TypeScript比較条件とZodの数値・文字列・配列制約から候補値を抽出する。
2. Vitest/Jestテスト内の実値と照合し、確認済み・部分確認・未確認を判定する。
3. Diagnostics、Hover、CodeLens、ステータスバーへ表示する。
4. Vitestの`it.each`またはxUnitの`[Theory]`ひな形をコピーするか、選択したテストファイルへ挿入する。
5. 指定ファイルとテスト名だけでVitestを実行するか、指定プロジェクトと完全修飾名フィルターだけでxUnitを実行する。
6. TypeScript/Zod、OpenAPI、C#、DBの制約を照合し、4層ドリフトを表示する。
7. 重複入力、恒真アサーション、境界を含まない増殖テストを診断する。テストを自動削除しない。

## 型付き境界抽出

- 数値演算子: `<`、`<=`、`>`、`>=`、`==`、`===`、`!=`、`!==`
- 小数・指数表記を厳密に扱い、安全整数を超える値は丸めず除外
- Zodの`.min()`、`.max()`、`.gt()`、`.gte()`、`.lt()`、`.lte()`、`.length()`、符号制約
- 文字列長は実際の文字列、配列長は実際の配列を候補として生成
- Zod由来ではない同名メソッドは除外

## 4層契約確認

次の制約を読み、正規化した同一キー・同一種別だけで差分を判定する。

- TypeScript / Zod
- OpenAPI JSON/YAML
- C# / FluentValidation / EF Core
- SQL DDL / EF Core Migration

名寄せできない項目は推測せず、未照合のままとする。

## MCP

同梱の読み取り専用MCPサーバーは次の3ツールを公開する。

| ツール | 結果 |
| --- | --- |
| `get_boundary_gaps` | 既存テストで未検証のTypeScript/Zod境界 |
| `verify_4tier_boundaries` | 4層間の正規化済みドリフト |
| `prune_redundant_tests` | 重複入力、恒真、非境界増殖の候補。ファイル変更なし |

## コマンドと設定

| コマンド・設定 | 内容 |
| --- | --- |
| `Yubisashi: Scan Boundary Values` | 現在の文書を再解析し、境界数を表示する |
| `Yubisashi: Refresh Workspace Coverage` | 開いている文書とワークスペースのテストを再照合する |
| `Yubisashi: Verify 4-Tier Contract Drift` | 4層のドリフトを出力チャネルへ表示する |
| `Yubisashi: Run Focused Vitest/xUnit` | 指定ファイル/プロジェクトとテスト名だけでVitest/xUnitを実行する |
| Quick Fix: Copy/Insert Vitest scaffold | `it.each`ひな形をコピーまたは選択したテストファイルへ挿入する |
| `yubisashi.enabled` | 解析の有効・無効。既定値は`true` |
| `yubisashi.maxTestFiles` | 読み込むテストファイル上限。既定値は`500` |

## 安全上の制限

解析はローカルで完結する。大規模ワークスペースでファイルハンドルを使い切らないよう、テストファイルの同時読取数は8件までに制限する。動的制約、独自バリデータ、複雑なC#継承、方言固有SQL、解決できないOpenAPI参照は推測せず除外する。Pruningは診断だけである。限定実行にローカルVitestがない場合は実行せず、全テストへフォールバックしない。

バグ報告と要望: [GitHub Issues](https://github.com/furukawa658/vscode-chat-tools/issues)。ライセンス: MIT。
