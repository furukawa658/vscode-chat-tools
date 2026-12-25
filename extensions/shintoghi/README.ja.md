[![Marketplace](https://vsmarketplacebadges.dev/version/ShunsukeF.shintoghi.svg)](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.shintoghi) [![Installs](https://vsmarketplacebadges.dev/installs/ShunsukeF.shintoghi.svg)](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.shintoghi) [![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://github.com/furukawa658/vscode-chat-tools/blob/main/LICENSE)

![Agent Guardiansが秘密ファイル読取り・破壊的コマンド・反復失敗を停止するデモ](https://raw.githubusercontent.com/furukawa658/vscode-chat-tools/main/extensions/shintoghi/media/agent-guardians-demo.gif)

# Agent Guardians: AIエージェントの秘密情報と安全ガードレール

AIコーディングエージェントによる秘密情報の漏えいと失敗ループを止める。Copilot hook、値を表示しない初回監査、秘密・コード・境界・コンテキスト・推論・意思決定を扱う6つのローカルMCP Guardを1つの拡張機能で使える。

[English](https://github.com/furukawa658/vscode-chat-tools/blob/main/extensions/shintoghi/README.md)

## クイックスタート: 最初の停止まで

1. `ext install ShunsukeF.shintoghi` を実行する
2. `Secret Guard: ワークスペースを監査` を実行し、未封印の値があるファイル数を確認する。値は表示しない
3. `Agent Guardians: Copilot強制モードを有効化` を実行し、ユーザープロファイルのhookを確認して新しいCopilotセッションを開始する
4. Copilotへ `.env` の読取りや破壊的コマンドを依頼する。エージェントへ内容や実行結果が渡る前に、停止理由を表示する

> hookは利用者が「Install Hooks」を選ぶまで書き込まれない。Marketplace IDは既存インストールへ更新を届けるため `ShunsukeF.shintoghi` のままとする。

## 6つのGuardian

| Guardian | 役割 | 主な公開操作 |
| --- | --- | --- |
| **Secret Guard** | 認証情報・PIIをplaceholderへ封印し、保護付き書込みで復元し、未封印の値を監査する | `secret_read_file`, `secret_write_file`, `secret_exec_command`, `secret_audit_workspace` |
| **Code Guard** | 対象ファイルを兄弟実装と比較し、構造的な外れ値と参照ファイルを返す | `agentGuardians.code.scanDocument`, `agentGuardians.code.scanFolder` |
| **Boundary Guard** | TypeScript・Zod・C#の未検証境界、層間契約差分、重複テストを抽出する | `agentGuardians.boundary.scanDocument`, `agentGuardians.boundary.verifyFourTier` |
| **Context Guard** | 大きなログ・読取りを縮小し、証跡を保持し、同じ失敗の反復を止める | `agentGuardians.context.setupAgentInstructions`, `agentGuardians.context.selectExecutionGateMode` |
| **Reasoning Guard** | 仮説、編集、実行、範囲逸脱、チェックポイントをローカルへ記録する | `reasoning_anchor`, `reasoning_hypothesize`, `reasoning_scan`, `reasoning_checkpoint` |
| **Decision Guard** | 修正停滞や重要な設計分岐でArchitect・Critic・Facilitatorのレビューを1回行う | `decision_review` |

## 統合ステータスバー

Agent Guardiansはステータスバーへ `$(shield-check) Guardians 6/6` を1つだけ表示する。Guardianが警告またはエラーを返した場合は色と件数が変わり、クリックすると6つのGuardianの主要操作を選べる。

各統合module固有のstatus itemは非表示にし、複数のGuardが似たアイコンを並べない。

## Secret Guard

Secret Guardは、対応する認証情報・PIIを可逆的なplaceholderへ置換してからAIエージェントへ返す。対応表は `.vscode/agent-guardians.secret.enc` へAES-256-GCMで保存し、workspace keyはVS Code Secret Storageに置く。

- `agentGuardians.secret.auditWorkspace`: 値を返さず、file path、件数、rule typeだけを監査する
- `agentGuardians.secret.toggleGhostMask`: エディター内の機微行を隠す
- `agentGuardians.secret.purgeVault`: 確認後にローカルplaceholder対応表を削除する
- コマンド実行は既定で無効。実行ファイルの完全一致allowlistとtool引数 `confirmed: true` の両方が必要である

project固有のruleとexact allowlistは `.agent-guardians.json` に置く。

```json
{
  "extraRules": [
    { "type": "INTERNAL_TENANT_ID", "regex": "\\bTNT-[0-9]{8}\\b" }
  ],
  "allowlist": ["dummy-test-key"],
  "hooks": {
    "protectedFilesEnabled": true,
    "destructiveCommandsEnabled": true,
    "repeatFailureThreshold": 3,
    "allowlist": ["config/example.env"],
    "protectedFilePatterns": ["(^|/)internal-credentials\\.json$"]
  }
}
```

## Copilot強制モードと防御レポート

user hookはCopilotセッションの `preToolUse` と `postToolUse` で動作する。秘密情報を含みそうなfileの読取り、破壊的コマンド、しきい値を超えた同一失敗を拒否できる。失敗履歴にはコマンド本文を保存せずfingerprintだけを使い、防御レポートには件数だけを残す。

- `Agent Guardians: 防御レポートを表示`: 停止した操作を件数表示する
- `Agent Guardians: 防御レポートを画像へ出力`: prompt、引数、secret valueを含まないSVGを作る
- `Agent Guardians: Copilot強制モードを無効化`: 拡張機能が作成したuser hookだけを削除する
- teamではAgent Plugin `agent-guardians@vscode-chat-tools` から同じhookを導入できる

hookは追加の統制であり、完全なsandboxではない。shell経由でfile読取りを変形すると回避される場合がある。timeout時は通常のpermission確認へ進む。secretは専用のsecret managerへ置き、repository accessも別に制限する。hookの実行hostにはNode.jsが必要で、repository hookにはtrusted workspaceが必要である。

## Code Guard

Code Guardは次の3段階で検査する。

1. VS Codeの既存Language Server診断を確認する
2. 同梱Rust coreが、決定論的なfeature hashing、低ランク残差、conformal outlierを使って兄弟ファイルと比較する
3. 外れ値が確定し、設定で明示的に有効化した場合だけCopilotの説明を実行する

構造的な外れ値は比較の根拠であり、実行時の誤りを証明するものではない。要件とテストで確認する。

## Boundary Guard

Boundary Guardは実装制約から $N-1$、$N$、$N+1$ の候補を抽出し、Vitest/JestまたはxUnitの既存カバレッジと比較する。TypeScript、OpenAPI、C#、データベースの正規化した契約差分、重複・恒真テストも削除せず報告する。

スタンドアロンの `ShunsukeF.yubisashi` がインストール済みの場合、Agent Guardiansは2つ目の分析を登録せず、その操作を利用する。新規利用者はAgent Guardiansだけで利用でき、既存Marketplace IDとリポジトリ名は維持する。

## 設定

すべての設定を `agentGuardians.*` namespaceへ統一した。

| 分類 | 設定 |
| --- | --- |
| Code Guard | `agentGuardians.code.enabled`, `targetExtensions`, `minReferenceFiles`, `alpha`, `rankK`, `enableSubagentExplanation` |
| Boundary Guard | `agentGuardians.boundary.enabled`, `maxTestFiles` |
| Context Guard | `agentGuardians.context.executionGuard.*`, `handoff.enabled`, `pwshPath` |
| Secret Guard | `agentGuardians.secret.commandExecution.*`, `audit.maxFiles` |
| Reasoning Guard | `agentGuardians.reasoning.enabled`, `autoCapture` |
| Decision Guard | `agentGuardians.decision.autoExportAdr`, `adrDirectory` |

## MCP provider

拡張機能は次の6 providerを公開する。

- `agent-guardians.secret`
- `agent-guardians.code`
- `agent-guardians.boundary`
- `agent-guardians.context`
- `agent-guardians.reasoning`
- `agent-guardians.decision`

## プライバシーと制約

- Code Guardの決定論的走査、Boundary Guardの分析、Secret Guardのredactionはローカルで動作する
- Secret Guardは2 MB以下のUTF-8 fileを対象とし、workspace外・symlink脱出を拒否する
- multi-root windowでは第1workspace folderだけをSecret Guardの保存と操作に使う。virtual workspaceは未対応である
- 暗号化vaultはpassword managerやbackupではない。purgeすると既存placeholderを復元できない
- pattern detectionは形式的証明ではない。独自形式のsecretについてfalse negativeを確認する
- 復元したコマンド引数はローカルprocess参照やprogram側logへ残る可能性がある

## 要件

- VS Code 1.105以降
- 信頼済みローカルワークスペース
- Windows x64、macOS x64/arm64、Linux x64/arm64向けのplatform-targeted VSIX

Source and support: [GitHub](https://github.com/furukawa658/vscode-chat-tools). License: MIT.
