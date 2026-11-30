# Copilot Chat Power Pack

作業の文脈を保ち、止まったタスクを再開し、繰り返す作業を自動化する。コード検証、境界値テスト、再利用可能なAgent Skillへの変換まで、Copilot Chatの作業を途切れにくくする。

1回のインストールで次の8つがそろう。

| 拡張機能 | こんな場面で使う |
| --- | --- |
| [Tsugi](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.tsugi) | チャットが長くて重い。作業内容を新しいチャットへ引き継ぐ |
| [Eien](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.eien) | 夜間に処理が止まる。チャットを再開し、Gitのチェックポイントを残す |
| [Ne](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.ne-memory) | 同じ修正指示が戻ってくる。一度確認して再利用できるルールにする |
| Makaseru MCP | 軽量エージェントへ限定タスクを渡す。不明点は親へ戻し、完了根拠を検証する |
| Shintoghi | AI生成コードが通るが、同じフォルダーの実装構造から外れている疑いがある |
| Yubisashi | TypeScriptとZodの境界値を式から算出し、対象テストのひな形を作る |
| Chizu MCP | コードベース全体を読む前に地図を返し、影響を確認して安全な変更を支援する |
| Waza | 選んだ作業記録とGit差分から、検証済みのAgent Skillを作る |

必要な拡張機能だけ個別に入れることもできる。各ページでセットアップ、プライバシー、設定を確認できる。

ソースと不具合報告は [GitHub](https://github.com/furukawa658/vscode-chat-tools) にある。ライセンス: MIT。
