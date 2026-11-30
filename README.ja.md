# vscode-chat-tools

Copilot Chatと日常の開発作業が途切れる場面を、9つの拡張機能でつなぐ。

コンテキストが限界に近づく前、夜間作業が途中で止まったとき、同じ修正指示を繰り返したとき、軽量エージェントへ作業を任せるとき、AI生成コードの構造や境界値、基本設計書との差分、コードベースの影響範囲を確かめるとき、完了した手順を再利用するときに使える。Tsugi・Eien・Ne・Makaseru・Shintoghi・Yubisashi・Shitatame・Chizu・Wazaは責務を分ける。個別にも入れられるが、[Pack](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.vscode-chat-tools-pack)なら作業をつなぐ8つを一度にそろえられる。

| 拡張機能 | こんな場面で使う |
| --- | --- |
| [Tsugi](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.tsugi) | 長いチャットの応答が鈍い。使用率を見て、作業内容を新しいチャットへ引き継ぐ |
| [Eien](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.eien) | 夜間のAIクレジット予算に達したら厳格に停止し、静かになったチャットを再開してGitのチェックポイントを残す |
| [Ne](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.ne-memory) | 同じ修正指示を繰り返す。内容を確認して、再利用できるルールにする |
| Makaseru MCP | 軽量エージェントへ小さな作業を渡す。親へ判断を戻し、完了後は許可範囲・根拠・ファイルの実状態を確かめる |
| Shintoghi | AIが書いたコードは通るが、同じフォルダーの実装構造から浮いている |
| [Yubisashi](extensions/yubisashi/README.ja.md) | TypeScriptとZodの境界値を推測ではなく式から算出し、対象テストだけを作る |
| Shitatame | C#、TypeScript Zod、SQL DDLの変更と基本設計書の差分を検知し、該当文書だけ更新する |
| [Chizu MCP](extensions/chizu/README.md) | VS Codeの地図・型・呼び出し元・依存関係を使い、影響を確認してから安全に変更する |
| [Waza](extensions/waza/README.ja.md) | 選んだ作業記録とGit差分から、確認と検証を経たAgent Skillを作る |
| [Pack](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.vscode-chat-tools-pack) | 作業をつなぐ8つの拡張機能をまとめて導入する |

## 開発

- `bun run build` でバンドル、`bun test C:/.../tests` でテストする
- 公開はGitHub Actionsの `publish` を手動実行する(`VSCE_PAT` が必要)。公開済みの版は再公開できないため、`package.json` の版を上げる
- Tsugi・Eien・Neは非公開のチャット保存形式を読む。形式が変わったら `src/core/session.ts` を直し、該当する3拡張とPackを再公開する
