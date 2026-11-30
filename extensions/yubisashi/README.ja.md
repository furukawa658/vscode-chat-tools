# Yubisashi - 境界を指差し確認する

境界の欠陥は、制約の切替点に潜む。`<`と`<=`の取り違え、`VARCHAR(30)`とOpenAPIの`maxLength: 50`の不一致、正常値ばかりを繰り返すテストなどである。Yubisashiは境界値を決定論的に抽出し、まだ検証していない値だけを示す。

名称は日本の安全活動「指差し呼称」に由来する。LLMへテスト値を推測させず、重要な値を明示して確認する。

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
