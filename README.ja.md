# vscode-chat-tools

Copilot Chatと日常の文書作業が途切れる場面を、17個の拡張機能でつなぐ。

Tsugi・Eien・Ne・Makaseru・Shintoghi・Yubisashi・ZOD-X-RAY・Kagi・Shitatame・Chizu・JA Biz Lint・WazaはCopilot Chat作業を分担し、FastmdはMarkdownのビジュアル編集を担う。個別にも導入できる。[Pack](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.vscode-chat-tools-pack)には作業をつなぐ10個をまとめて導入できる。

| 拡張機能 | こんな場面で使う |
| --- | --- |
| [Tsugi](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.tsugi) | 長いチャットの応答が鈍い。使用率を見て、作業内容を新しいチャットへ引き継ぐ |
| [Eien](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.eien) | 夜間のAIクレジット予算に達したら厳格に停止し、静かになったチャットを再開してGitのチェックポイントを残す |
| [Ne](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.ne-memory) | 同じ修正指示を繰り返す。内容を確認して、再利用できるルールにする |
| Makaseru MCP | 軽量エージェントへ小さな作業を渡す。親へ判断を戻し、完了後は許可範囲・根拠・ファイルの実状態を確かめる |
| [AGENT GUARD - Shintoghi](extensions/shintoghi/README.ja.md) | 構造ガード、ContextTrim、THINK-X-RAY、Hyogiを1拡張で導入する。既存の `ShunsukeF.shintoghi` IDを維持する |
| [Yubisashi](extensions/yubisashi/README.ja.md) | TypeScriptとZodの境界値を推測ではなく式から算出し、対象テストだけを作る |
| [ZOD-X-RAY](extensions/zod-xray/README.ja.md) | TypeScriptのZodスキーマをAI in the loop向けに診断し、修復候補、境界値、LLM向けJSON Schema、依存スライスを返す |
| [Kagi](extensions/kagi/README.ja.md) | AIエージェントが認証情報やPIIを含むファイルを調べるとき、生の値を返さない |
| Shitatame | C#、TypeScript Zod、SQL DDLの変更と基本設計書の差分を検知し、該当文書だけ更新する |
| [RepoMap MCP](extensions/chizu/README.ja.md) | VS Codeの地図・型・呼び出し元・トークン節約推定・依存関係を使い、影響を確認してから安全に変更する |
| [JA Biz Lint](extensions/ja-biz-lint/README.ja.md) | 日本語ビジネス文書の読みづらさをローカル診断し、VS CodeとMCPへ修正候補を返す |
| [Waza](extensions/waza/README.ja.md) | 選んだ作業記録とGit差分から、確認と検証を経たAgent Skillを作る |
| [Fastmd](extensions/fastmd/README.ja.md) | ブロック、表、コード、Mermaidを直接編集しながら通常のMarkdownファイルを保持する |
| [Pack](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.vscode-chat-tools-pack) | 作業をつなぐ9つの拡張機能をまとめて導入する |

## 開発

- `bun run build` でバンドル、`bun test C:/.../tests` でテストする。FastmdはRustの `wasm32-unknown-unknown` ターゲットを必要とする
- 公開はGitHub Actionsの `publish` を手動実行する(`VSCE_PAT` が必要)。公開済みの版は再公開できないため、`package.json` の版を上げる
- Tsugi・Eien・Neは非公開のチャット保存形式を読む。形式が変わったら `src/core/session.ts` を直し、該当する3拡張とPackを再公開する
