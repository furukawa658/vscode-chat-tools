# Yubisashi - 境界を指差し確認する

境界の欠陥は、実装を一見しただけでは見つけにくい。`<`と`<=`の取り違え、Zodの`.max(50)`に対する51文字の未確認、同じ正常値を試すだけの重複テストがある。YubisashiはTypeScriptとZodの境界を示し、確認すべき値を決定論的に列挙する。

名称は、日本の安全活動である「指差し呼称」に由来する。大量のテストを推測で増やす代わりに、重要な値を指し示し、期待結果を明示する。

[English README](https://github.com/furukawa658/vscode-chat-tools/blob/main/extensions/yubisashi/README.md)

## 機能

- TypeScriptの`<`、`<=`、`>`、`>=`、`==`、`===`から$N-1$、$N$、$N+1$を算出する。
- Zodの`.min()`、`.max()`、`.gt()`、`.gte()`、`.lt()`、`.lte()`、`.length()`、符号制約から境界値を算出する。
- 検出した境界をDiagnosticsへ表示する。
- Hoverで候補値、期待する有効性、抽出理由を表示する。
- Quick FixからVitestの`it.each`ひな形をクリップボードへコピーする。対象処理の呼び出しは利用者が入力する。

## 使い方

1. TypeScriptまたはTSXファイルを開く。
2. 数値比較またはZodの長さ・数値制約を確認する。
3. 強調された式へカーソルを置き、境界表を確認する。
4. Quick Fixから`Yubisashi: Copy Vitest boundary scaffold`を選ぶ。
5. 関連するテストへ貼り付け、実際の対象処理とアサーションを記述する。

## 決定論的な解析

YubisashiはLLMへ境界値の推測を依頼しない。TypeScript ASTと式内の数値リテラルだけから値を作る。対象外の式には値を推測せず、結果を返さない。

初版は開いているTypeScript文書だけをローカルで解析する。コードを外部へ送信せず、ネットワーク接続も使わない。

## バージョン0.1の範囲

- TypeScript、TSX
- 数値リテラル比較と主要なZod制約
- クリップボードへのVitestひな形出力
- 本番コードとテストコードの自動書き換えなし
- OpenAPI、C#、EF Core、SQL DDL、層間契約検査は将来対応
- MCP、ミューテーションテスト、テスト削除、冗長テストの自動整理は将来対応

## コマンドと設定

| コマンド・設定 | 内容 |
| --- | --- |
| `Yubisashi: Scan Boundary Values` | 現在のTypeScript文書を再解析し、境界数を表示する |
| Quick Fix: Copy Vitest boundary scaffold | 境界値表をVitestの`it.each`ひな形としてコピーする |
| `yubisashi.enabled` | 解析の有効・無効。既定値は`true` |

バグ報告と要望: [GitHub Issues](https://github.com/furukawa658/vscode-chat-tools/issues)。ライセンス: MIT。
