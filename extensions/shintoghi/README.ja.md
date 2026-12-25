[![Marketplace](https://vsmarketplacebadges.dev/version/ShunsukeF.shintoghi.svg)](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.shintoghi) [![Installs](https://vsmarketplacebadges.dev/installs/ShunsukeF.shintoghi.svg)](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.shintoghi) [![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://github.com/furukawa658/vscode-chat-tools/blob/main/LICENSE)

![Agent Guardiansが秘密ファイル読取り・破壊的コマンド・反復失敗を停止するデモ](https://raw.githubusercontent.com/furukawa658/vscode-chat-tools/main/extensions/shintoghi/media/agent-guardians-demo.gif)

# Agent Guardians: AIエージェントの秘密情報と安全ガードレール

AIコーディングエージェントによる秘密情報の漏えいと失敗ループを止める。Copilot hook、値を表示しない初回監査、秘密・コード・境界・コンテキスト・推論・意思決定・Issueの準備度を扱う7つのローカルMCP Guardを1つの拡張機能で使える。

[English](https://github.com/furukawa658/vscode-chat-tools/blob/main/extensions/shintoghi/README.md)

## クイックスタート: 最初の停止まで

1. `ext install ShunsukeF.shintoghi` を実行する
2. `Secret Guard: ワークスペースを監査` を実行し、未封印の値があるファイル数を確認する。値は表示しない
3. `Agent Guardians: Copilot強制モードを有効化` を実行し、ユーザープロファイルのhookを確認して新しいCopilotセッションを開始する
4. Copilotへ `.env` の読取りや破壊的コマンドを依頼する。エージェントへ内容や実行結果が渡る前に、停止理由を表示する

> hookは利用者が「Install Hooks」を選ぶまで書き込まれない。Marketplace IDは既存インストールへ更新を届けるため `ShunsukeF.shintoghi` のままとする。

## 7つのGuardian

| Guardian | 役割 | 主な公開操作 |
| --- | --- | --- |
| **Secret Guard** | 認証情報・PIIをplaceholderへ封印し、保護付き書込みで復元し、未封印の値を監査する | `secret_read_file`, `secret_write_file`, `secret_exec_command`, `secret_audit_workspace` |
| **Code Guard** | 対象ファイルを兄弟実装と比較し、構造的な外れ値と参照ファイルを返す | `agentGuardians.code.scanDocument`, `agentGuardians.code.scanFolder` |
| **Boundary Guard** | TypeScript・Zod・C#の未検証境界、層間契約差分、重複テストを抽出する | `agentGuardians.boundary.scanDocument`, `agentGuardians.boundary.verifyFourTier` |
| **Context Guard** | 大きなログ・読取りを縮小し、証跡を保持し、同じ失敗の反復を止める | `agentGuardians.context.setupAgentInstructions`, `agentGuardians.context.selectExecutionGateMode` |
| **Reasoning Guard** | 仮説、編集、実行、範囲逸脱、チェックポイントをローカルへ記録する | `reasoning_anchor`, `reasoning_hypothesize`, `reasoning_scan`, `reasoning_checkpoint` |
| **Decision Guard** | 修正停滞や重要な設計分岐でArchitect・Critic・Facilitatorのレビューを1回行う | `decision_review` |
| **Issue Readiness Guard** | GitHub Issueを起票する前に、確認方法、範囲、環境、互換性判断、未確定事項の不足を検査する | `agentGuardians.issue.inspectDraft`, `issue_readiness_inspect` |

## 統合ステータスバー

Agent Guardiansはステータスバーへ `$(shield-check) Guardians 7/7` を1つだけ表示する。Guardianが警告またはエラーを返した場合は色と件数が変わり、クリックすると7つのGuardianの主要操作を選べる。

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

## Issue Readiness Guard

Issue草稿が実装へ渡せる状態かを検査する。対象は、目的、現状と期待する状態、完了条件とその確認方法、対象と対象外、環境ごとの確認内容、互換性の判断、未確定事項、曖昧な表現、認証情報らしい文字列である。判定は決定論的なルールだけで行い、AIモデルやGitHub APIは呼び出さない。**ready は内容の正しさを保証しない。** 起票の承認は人が行う。

コマンドは、開いているMarkdown、選択範囲、または選んだファイルを対象にする。タイトルはfront matter、先頭の `# ` 見出し、入力欄の順で取得する。

| コマンド | 動作 |
| --- | --- |
| `Issue Readiness Guard: Issue草稿を検査` | blocker、warning、questionを一覧する |
| `Issue Readiness Guard: 不足節の差分を表示` | 記入欄だけの節を差分で示す。原文は変えない |
| `Issue Readiness Guard: 選んだ節を草稿へ追加` | 選んだ節を、確認後にだけ末尾へ追加する |
| `Issue Readiness Guard: 最新の判定JSONをコピー` | 構造化した判定結果をコピーする |
| `Issue Readiness Guard: gh issue検査hookを導入` | 設定内容を表示し、承認後に `.github/hooks` へ書き込む |

MCPの `issue_readiness_inspect` と `issue_readiness_preview` は同じ判定を返し、何も書き込まない。

`ready` になる草稿の例:

```markdown
## 目的
表計算ソフトで開く利用者が文字化けを直さずに済むようにする。
## 現状
BOMなしのUTF-8で出力している。
## 期待する状態
先頭にBOMを付けて出力する。
## 完了条件
- [ ] 先頭3バイトがBOMになる。確認: `bun test tests/export.test.ts`
## 対象範囲
- 一覧画面のCSV出力
## 対象外
- 取込み処理
## 対象環境
| 環境 | 確認内容 |
| --- | --- |
| Windows | 表計算ソフトで開く |
```

### gh issue検査hook（任意）

Copilotの `preToolUse` で `gh issue create` と `gh issue edit` を実行前に検査する。

- blockerがあれば拒否して不足項目を返す。warningとquestionは承認を求める。readyの場合は判定を返さず、通常の権限確認に進む
- 本文はリポジトリ内のファイルを `--body-file` で渡す。`--body`、標準入力、エディター、Web、テンプレート入力は拒否する。リンク、リポジトリ外、2 MB超のファイル、同じ行で `gh issue` より前に別の処理を実行するコマンドも拒否する
- Copilotを使わずに試す: `node .github/hooks/agent-guardians-issue-readiness.cjs --dry-run "gh issue create --title T --body-file draft.md"`
- Node.jsが必要である。**hookがtimeout（10秒）した場合、Copilotは通常の権限確認へ進む。** `gh api`、`curl`、Web画面、aliasは検査しないため、完全なsandboxではない。無人実行では承認要求は拒否として扱われる

### policy

`.agent-guardians.json` でprojectごとに上書きする。不正な設定は警告して既定値を使う。policyからコマンド実行や検出パターンの追加はできない。

```json
{
  "issueReadiness": {
    "enabled": true,
    "minimumAcceptanceItems": 1,
    "requireEvidencePerAcceptance": true,
    "requireEnvironmentMatrix": true,
    "requireScope": true,
    "requireOutOfScopeWhenContractChanges": true,
    "unresolvedUnknownsBlock": true,
    "requiredFields": [],
    "ignoredRules": []
  }
}
```

検出は日本語と英語の見出し・語句に基づくため、見落としや過剰検出がある。合わないルールは `ignoredRules` で外せる。`secret-like-content` は外せない。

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
| Issue Readiness Guard | `agentGuardians.issue.enabled` |

## MCP provider

拡張機能は次の7 providerを公開する。

- `agent-guardians.secret`
- `agent-guardians.code`
- `agent-guardians.boundary`
- `agent-guardians.context`
- `agent-guardians.reasoning`
- `agent-guardians.decision`
- `agent-guardians.issue`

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
