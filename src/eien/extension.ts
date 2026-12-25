import * as vscode from "vscode";
import { mkdirSync, appendFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { platform } from "node:os";
import { randomUUID } from "node:crypto";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { listSessionFiles, loadSession } from "../core/session";
import { lastRequestState } from "../core/usage";
import { diagnose } from "../core/diagnose";
import { checkpoint, restoreCheckpoint } from "../core/git";
import { chatSessionsDir, workspaceFolders, sendToCurrentChat } from "../core/workspace";
import { calculateSessionCreditDelta, CreditBaseline, hasUnmeasuredCompletedRequest, isBudgetReached, snapshotSessionCredits } from "./budget";
import { formatStopReport, shouldSendContinuation } from "./policy";
import { compatibilityIssueUrl, formatRunSummary, NightCapRunRecord, NightCapStopReasonCode } from "./run-record";

const CONTINUE_PROMPT =
  "作業を続ける。利用者への質問で止まらず、判断できない事項は eien-questions.md に書き、他の作業を先に進める。完了したら完了条件を満たしたか確認して報告する。";
const execFileAsync = promisify(execFile);

async function clickApproval(ctx: vscode.ExtensionContext): Promise<{ clicked: boolean; detail: string }> {
  const scripts = vscode.Uri.joinPath(ctx.extensionUri, "scripts").fsPath;
  let command = "";
  let args: string[] = [];
  if (platform() === "win32") {
    command = "powershell.exe";
    args = ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", join(scripts, "auto-click.ps1")];
  } else if (platform() === "darwin") {
    command = "osascript";
    args = [join(scripts, "auto-click.applescript")];
  } else if (platform() === "linux") {
    command = "python3";
    args = [join(scripts, "auto-click.py")];
  } else {
    return { clicked: false, detail: "unsupported platform" };
  }
  try {
    const { stdout } = await execFileAsync(command, args, { timeout: 5000, windowsHide: true });
    const result = stdout.trim();
    if (platform() === "darwin") {
      return result && result !== "button-not-found" && !result.startsWith("error:")
        ? { clicked: true, detail: result }
        : { clicked: false, detail: result };
    }
    const parsed = JSON.parse(result || "{}");
    return { clicked: parsed.clicked === true, detail: parsed.button ?? parsed.reason ?? "unknown" };
  } catch (error) {
    const output = (error as { stdout?: string; message?: string }).stdout?.trim();
    return { clicked: false, detail: output || (error as Error).message };
  }
}

export function activate(ctx: vscode.ExtensionContext) {
  const cfg = () => vscode.workspace.getConfiguration("eien");
  const dir = chatSessionsDir(ctx);
  const reportPath = join(ctx.globalStorageUri.fsPath, "morning-report.md");
  const log: string[] = [];
  let active = false;
  let startedAt = 0;
  let runId = "";
  let interventions = 0;
  let checkpoints = 0;
  let creditBudget = 0;
  let creditBaselines: Record<string, CreditBaseline> = {};
  let latestRunRecord = ctx.globalState.get<NightCapRunRecord>("eien.latestRunRecord");
  let runGeneration = 0;
  let timer: NodeJS.Timeout | undefined;
  const bar = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 100);
  ctx.subscriptions.push(bar);

  const report = (line: string) => {
    const l = `- ${new Date().toISOString()} ${line}`;
    log.push(l);
    mkdirSync(ctx.globalStorageUri.fsPath, { recursive: true });
    appendFileSync(reportPath, l + "\n", "utf8");
  };

  const copyRunSummary = async (record = latestRunRecord) => {
    if (!record) return vscode.window.showWarningMessage("NightCapの完了済み実行記録がない。");
    await vscode.env.clipboard.writeText(formatRunSummary(record));
    await vscode.window.showInformationMessage("NightCapの実行要約をコピーした。");
  };

  const reportCompatibility = async (record = latestRunRecord) => {
    if (!record) return vscode.window.showWarningMessage("NightCapの完了済み実行記録がない。");
    const url = compatibilityIssueUrl(record, vscode.version, platform());
    await vscode.env.openExternal(vscode.Uri.parse(url));
  };

  const reviewNightCap = async () => {
    await vscode.env.openExternal(vscode.Uri.parse("https://marketplace.visualstudio.com/items?itemName=ShunsukeF.eien&ssr=false#review-details"));
  };

  const persistRunRecord = async (record: NightCapRunRecord) => {
    const runsDir = join(ctx.globalStorageUri.fsPath, "runs");
    mkdirSync(runsDir, { recursive: true });
    writeFileSync(join(runsDir, `${record.runId}.json`), `${JSON.stringify(record, null, 2)}\n`, "utf8");
    latestRunRecord = record;
    await ctx.globalState.update("eien.latestRunRecord", record);
  };

  const temporaryIndex = (purpose: string) => {
    const indexDir = join(ctx.globalStorageUri.fsPath, "indexes");
    mkdirSync(indexDir, { recursive: true });
    return join(indexDir, `eien-${purpose}-${randomUUID()}`);
  };

  const stop = async (
    reasonCode: NightCapStopReasonCode,
    why: string,
    measuredCredits?: number,
    cancelChat = false,
  ) => {
    if (!active) return;
    active = false;
    runGeneration += 1;
    if (timer) clearInterval(timer);
    bar.hide();
    if (cancelChat) {
      try {
        await vscode.commands.executeCommand("workbench.action.chat.cancel");
        report("サーキットブレーカー: 実行中のChatをキャンセル");
      } catch (error) {
        report(`サーキットブレーカー: Chatキャンセル失敗: ${(error as Error).message}`);
      }
    }
    saveCheckpoint(interventions + 1, "stop");
    let consumed: number | null = measuredCredits ?? null;
    let detail = `${why} 消費=不明 介入=${interventions}`;
    try {
      if (consumed === null) consumed = consumedCredits();
      detail = formatStopReport(why, consumed, interventions);
    } catch (error) {
      detail += ` 消費確認失敗=${(error as Error).message}`;
    }
    report(`停止: ${detail}`);
    const record: NightCapRunRecord = {
      schemaVersion: 1,
      runId,
      startedAt: new Date(startedAt).toISOString(),
      stoppedAt: new Date().toISOString(),
      extensionVersion: ctx.extension.packageJSON.version,
      stopReasonCode: reasonCode,
      consumedCredits: consumed,
      interventions,
      checkpoints,
    };
    try {
      await persistRunRecord(record);
    } catch (error) {
      report(`実行記録の保存失敗: ${(error as Error).message}`);
    }
    void vscode.window.showInformationMessage(
      `NightCap停止: ${why}。`,
      "朝の報告",
      "要約をコピー",
      "互換性を報告",
      "レビュー",
    ).then(async (action) => {
      if (action === "朝の報告") await vscode.commands.executeCommand("eien.report");
      else if (action === "要約をコピー") await copyRunSummary(record);
      else if (action === "互換性を報告") await reportCompatibility(record);
      else if (action === "レビュー") await reviewNightCap();
    });
  };

  const saveCheckpoint = (number: number, label: string): boolean => {
    const folders = workspaceFolders();
    if (folders.length === 0) {
      report(`チェックポイント#${number}失敗: Gitワークスペースがない`);
      return false;
    }
    let allSaved = true;
    let savedRepositories = 0;
    for (const folder of folders) {
      try {
        const commit = checkpoint(folder, "refs/eien/checkpoint", temporaryIndex("checkpoint"), `eien checkpoint #${number}${label ? ` (${label})` : ""}`);
        if (commit) {
          savedRepositories += 1;
          checkpoints += 1;
          report(`チェックポイント#${number} ${folder} ${commit.slice(0, 8)}`);
        } else {
          report(`チェックポイント#${number}対象外 ${folder}: Gitリポジトリではない`);
        }
      } catch (error) {
        report(`チェックポイント#${number}失敗 ${folder}: ${(error as Error).message}`);
        allSaved = false;
      }
    }
    if (savedRepositories === 0) {
      report(`チェックポイント#${number}失敗: Gitワークスペースがない`);
      return false;
    }
    return allSaved;
  };

  const captureCreditBaselines = () => {
    if (!dir) return;
    const next: Record<string, CreditBaseline> = {};
    for (const file of listSessionFiles(dir)) next[file.path] = snapshotSessionCredits(loadSession(file.path));
    creditBaselines = next;
  };

  const consumedCredits = () => {
    if (!dir) return 0;
    let consumed = 0;
    for (const file of listSessionFiles(dir)) {
      const session = loadSession(file.path);
      if (hasUnmeasuredCompletedRequest(session, startedAt)) throw new Error(`${file.path} にAIクレジット値のない完了済みリクエストがある`);
      consumed += calculateSessionCreditDelta(session, creditBaselines[file.path] ?? {}, startedAt);
    }
    return consumed;
  };

  const tripCircuitBreaker = async (
    reasonCode: NightCapStopReasonCode,
    reason: string,
    measuredCredits?: number,
  ) => stop(reasonCode, reason, measuredCredits, true);

  let tickRunning = false;
  const tick = async () => {
    if (!active || !dir || tickRunning) return;
    const tickGeneration = runGeneration;
    tickRunning = true;
    try {
      const maxHours = cfg().get<number>("maxHours", 8);
      const maxInt = cfg().get<number>("maxInterventions", 20);
      let consumed: number;
      try {
        consumed = consumedCredits();
      } catch (error) {
        return void (await tripCircuitBreaker("credit-unmeasured", `厳格モード: クレジット消費量を確認できない: ${(error as Error).message}`));
      }
      bar.text = `$(shield) NightCap ${consumed.toFixed(2)}/${creditBudget} AIC`;
      if (isBudgetReached(consumed, creditBudget)) return void (await tripCircuitBreaker("credit-limit", `厳格モード: AIクレジットが予算${creditBudget}へ到達(消費${consumed.toFixed(4)})`, consumed));
      if (Date.now() - startedAt > maxHours * 3600_000) return stop("time-limit", `経過${maxHours}時間の上限`);
      if (interventions >= maxInt) return stop("intervention-limit", `介入${maxInt}回の上限`);
      const files = listSessionFiles(dir);
      if (files.length === 0) return;
      const idleSec = (Date.now() - statSync(files[0].path).mtimeMs) / 1000;
      if (idleSec < cfg().get<number>("idleSeconds", 120)) return;
      let state;
      try {
        state = lastRequestState(loadSession(files[0].path));
      } catch (e) {
        return stop("session-unreadable", `保存形式を読めない: ${(e as Error).message}`);
      }
      if (state !== "streaming") return;
      saveCheckpoint(interventions + 1, "intervention");
      interventions++;
      if (cfg().get<boolean>("autoClickApprovals", false)) {
        const result = await clickApproval(ctx);
        if (result.clicked) {
          if (!active || tickGeneration !== runGeneration) return;
          report(`介入理由=処理中のまま${Math.round(idleSec)}秒更新なし。承認ボタンを自動クリック: ${result.detail}`);
          return;
        }
        if (!shouldSendContinuation(active, false, tickGeneration === runGeneration)) return;
        report(`承認ボタンの自動クリックをスキップ: ${result.detail}`);
      }
      if (!shouldSendContinuation(active, false, tickGeneration === runGeneration)) return;
      const latestFiles = listSessionFiles(dir);
      if (latestFiles.length === 0 || lastRequestState(loadSession(latestFiles[0].path)) !== "streaming") return;
      if (!shouldSendContinuation(active, false, tickGeneration === runGeneration)) return;
      report(`停止理由=処理中のまま${Math.round(idleSec)}秒更新なし(承認待ちの可能性)。継続指示を送信`);
      await sendToCurrentChat(CONTINUE_PROMPT);
    } finally {
      tickRunning = false;
    }
  };

  ctx.subscriptions.push(
    { dispose: () => timer && clearInterval(timer) },
    vscode.commands.registerCommand("eien.start", async () => {
      if (active) return vscode.window.showInformationMessage("NightCapはすでに監視中です。");
      if (!dir || !diagnose(dir).ok) return vscode.window.showWarningMessage("チャット保存ファイルを読めないため開始できない。");
      const previousBudget = ctx.globalState.get<number>("eien.nightCreditBudget");
      const input = await vscode.window.showInputBox({
        title: "NightCap: 厳格なAIクレジット予算",
        prompt: "今夜NightCapに使わせるAIクレジット上限を入力する。上限へ到達するとChatをキャンセルして再開を停止する。",
        placeHolder: "例: 50",
        value: previousBudget ? String(previousBudget) : undefined,
        validateInput: (value) => {
          const parsed = Number(value);
          return Number.isFinite(parsed) && parsed > 0 ? undefined : "0より大きい数値を入力してください。";
        },
      });
      if (input === undefined) return;
      const parsedBudget = Number(input);
      if (!Number.isFinite(parsedBudget) || parsedBudget <= 0) return;
      startedAt = Date.now();
      try {
        captureCreditBaselines();
      } catch (error) {
        return vscode.window.showWarningMessage(`クレジット基準値を読めないため開始できない: ${(error as Error).message}`);
      }
      await ctx.globalState.update("eien.nightCreditBudget", parsedBudget);
      creditBudget = parsedBudget;
      interventions = 0;
      checkpoints = 0;
      runId = randomUUID();
      if (!saveCheckpoint(0, "baseline")) {
        active = false;
        return vscode.window.showWarningMessage("チェックポイント#0を作成できないためNightCap監視を開始しない。");
      }
      runGeneration += 1;
      active = true;
      report(`開始: 厳格なAIクレジット予算=${creditBudget}`);
      bar.text = `$(shield) NightCap 0/${creditBudget} AIC`;
      bar.command = "eien.stop";
      bar.show();
      timer = setInterval(() => tick().catch((error) => report(`監視エラー: ${(error as Error).message}`)), 15000);
    }),
    vscode.commands.registerCommand("eien.stop", () => stop("manual", "手動停止")),
    vscode.commands.registerCommand("eien.report", async () => {
      mkdirSync(ctx.globalStorageUri.fsPath, { recursive: true });
      appendFileSync(reportPath, "");
      await vscode.window.showTextDocument(vscode.Uri.file(reportPath));
    }),
    vscode.commands.registerCommand("eien.copySummary", () => copyRunSummary()),
    vscode.commands.registerCommand("eien.reportCompatibility", () => reportCompatibility()),
    vscode.commands.registerCommand("eien.review", () => reviewNightCap()),
    vscode.commands.registerCommand("eien.restoreCheckpoint", async () => {
      if (active) return vscode.window.showWarningMessage("NightCapを停止してからチェックポイントを復元する。");
      const choice = await vscode.window.showWarningMessage(
        "最後のNightCapチェックポイントを復元する。通常indexと除外対象は変更せず、保存対象のファイルを上書きする。",
        { modal: true },
        "復元",
      );
      if (choice !== "復元") return;
      let restored = true;
      let restoredRepositories = 0;
      for (const folder of workspaceFolders()) {
        try {
          if (restoreCheckpoint(folder, "refs/eien/checkpoint", temporaryIndex("restore"))) {
            restoredRepositories += 1;
            report(`チェックポイント復元 ${folder}`);
          } else {
            report(`チェックポイント復元対象外 ${folder}: Gitリポジトリではない`);
          }
        } catch (error) {
          restored = false;
          report(`チェックポイント復元失敗 ${folder}: ${(error as Error).message}`);
        }
      }
      const message = restored && restoredRepositories > 0
        ? "NightCapチェックポイントを復元した。"
        : "復元できるNightCapチェックポイントがないか、一部の復元に失敗した。朝の報告を確認する。";
      await vscode.window.showInformationMessage(message);
    }),
  );
}

export function deactivate() {}
