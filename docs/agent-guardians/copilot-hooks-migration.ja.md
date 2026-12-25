# Copilot harnessへagent hookを移行する

Local harnessとCopilot harnessは別のhook contractを使う。設定fileをそのまま再利用できても、既存scriptが同じevent形状とtool名を受け取るとは限らない。

## 変更点

Copilotの `preToolUse` はcamel caseの `toolName` と `toolArgs` を受け取る。停止は次のtop-level decisionで返す。

```json
{
  "permissionDecision": "deny",
  "permissionDecisionReason": "Manual review is required."
}
```

PascalCase eventや `Read`、`Write`、`Edit` のようなClaude形式tool名を前提にしない。実際のCopilot sessionでeventを確認してからhookを使う。

## 移行チェック

1. Session targetでCopilotを選ぶ
2. Copilot event名 `preToolUse` を使う
3. tool名matcherとargument抽出を更新する
4. 診断文字列は標準エラーへ出し、標準出力には最後のJSONを1件だけ返す
5. deny、判定なし、command error、timeoutを別々に検証する
6. remote・containerのNode.js、path、user folderが異なる環境でも検証する
7. user、repository、agent、pluginのhook sourceに重複commandがないか確認する

## pluginとしてhookを配布する

Agent Pluginではhookと支援scriptを同じdirectoryへ置ける。

```text
plugin/
  plugin.json
  com.github.copilot/hooks/hooks.json
  scripts/review-tool.cjs
```

install cacheのpathを直接書かず `${PLUGIN_ROOT}` を使う。runtime stateをplugin directoryへ書かず、Copilot homeまたはplugin data領域へ置く。

Agent Guardiansはこの構造に合わせたpluginと、同じhookを導入できるVS Code拡張機能 `ShunsukeF.shintoghi` を提供する。
