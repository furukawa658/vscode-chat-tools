# AIコーディングエージェントに `.env` を読ませない

MCPツールで秘密値を伏せる設計でも、組込みのfile readerを使えば処理を回避できる。tool instructionだけでは、危険な操作を強制的に止められない。

GitHub Copilotで必要な最小構成は次の4点である。

1. `preToolUse` hookでtool実行前にイベントを受け取る
2. 外部送信せず、tool名とfile argumentだけを確認する
3. 秘密情報を含みそうなpathなら `permissionDecision: "deny"` を返す
4. 停止理由だけを残し、secret valueをlogへ書かない

## hook設定

```json
{
  "version": 1,
  "hooks": {
    "preToolUse": [
      {
        "type": "command",
        "command": "node /absolute/path/to/copilot-hook.cjs",
        "timeoutSec": 10
      }
    ]
  }
}
```

command hookは標準入力からJSONを1件読み、標準出力へJSONを1件返す。診断文字列は標準エラーへ出す。

## 停止結果

```json
{
  "permissionDecision": "deny",
  "permissionDecisionReason": "Agent Guardiansが秘密情報を含みそうなfileの読取りを停止した。guarded readerを使うか、明示的なallowlistを確認する。"
}
```

hookは対象tool eventへの追加統制であり、完全なsandboxではない。shell commandによる変形や符号化でfile読取りを回避される場合がある。timeout時は通常のpermission確認へ進む。secret manager、repository access control、hook sourceのreviewを併用する。

## 完全なGuardセットを導入する

Agent Guardiansは、このhook、Secret Guard、Code Guard、Context Guard、Reasoning Guard、Decision Guardを1つのVS Code拡張機能へまとめる。`ShunsukeF.shintoghi` をインストールし、初回workspace audit後にCopilot強制モードを有効化する。

hook stateはcommand fingerprintと停止件数だけを保存する。prompt、tool argument、file content、secret valueは保存しない。

- 拡張機能: [Agent Guardians on Visual Studio Marketplace](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.shintoghi)
- ソース: [furukawa658/vscode-chat-tools](https://github.com/furukawa658/vscode-chat-tools/tree/main/extensions/shintoghi)
