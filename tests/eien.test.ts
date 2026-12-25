import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { calculateSessionCreditDelta, hasUnmeasuredCompletedRequest, isBudgetReached, snapshotSessionCredits } from "../src/eien/budget";
import { formatStopReport, isSafeApprovalLabel, shouldSendContinuation } from "../src/eien/policy";
import { compatibilityIssueUrl, formatRunSummary, NightCapRunRecord } from "../src/eien/run-record";

describe("eien intervention safety", () => {
  test("NightCapへ改名しても拡張IDと既存契約を維持する", () => {
    const manifest = JSON.parse(readFileSync(path.resolve(import.meta.dir, "..", "extensions", "eien", "package.json"), "utf8"));
    expect(manifest.name).toBe("eien");
    expect(manifest.version).toBe("0.4.1");
    expect(manifest.displayName).toStartWith("NightCap");
    expect(manifest.contributes.commands.map((command: { command: string }) => command.command)).toEqual([
      "eien.start",
      "eien.stop",
      "eien.report",
      "eien.copySummary",
      "eien.reportCompatibility",
      "eien.review",
      "eien.restoreCheckpoint",
    ]);
    expect(Object.keys(manifest.contributes.configuration.properties)).toEqual([
      "eien.maxHours",
      "eien.idleSeconds",
      "eien.maxInterventions",
      "eien.autoClickApprovals",
    ]);
  });

  test("Allow Alwaysは自動承認対象にしない", () => {
    expect(isSafeApprovalLabel("Allow")).toBe(true);
    expect(isSafeApprovalLabel("Allow Always")).toBe(false);
    expect(isSafeApprovalLabel("continue")).toBe(true);
  });

  test("承認クリック待ち中に停止した場合は継続指示を送らない", () => {
    expect(shouldSendContinuation(false, false)).toBe(false);
    expect(shouldSendContinuation(true, true)).toBe(false);
    expect(shouldSendContinuation(true, false, false)).toBe(false);
    expect(shouldSendContinuation(true, false)).toBe(true);
  });

  test("通常停止の報告へ消費量と介入数を残す", () => {
    expect(formatStopReport("手動停止", 1.25, 3)).toBe("手動停止 消費=1.25 介入=3");
  });

  test("OS scriptはAllow Alwaysを既定対象にせず前面窓に限定する", () => {
    const scripts = path.resolve(import.meta.dir, "..", "extensions", "eien", "scripts");
    const powershell = readFileSync(path.join(scripts, "auto-click.ps1"), "utf8");
    const python = readFileSync(path.join(scripts, "auto-click.py"), "utf8");
    const applescript = readFileSync(path.join(scripts, "auto-click.applescript"), "utf8");
    expect(powershell.split("\n")[1]).not.toContain("Allow Always");
    expect(powershell).toContain("FocusedElement");
    expect(python.split("\n").find((line) => line.startsWith("ACCEPTED_NAMES"))).not.toContain("Allow Always");
    expect(python).toContain("STATE_ACTIVE");
    expect(applescript).not.toContain('acceptedNames to {"Allow", "Allow Always"');
    expect(applescript).toContain("frontmost is true");
  });
});

describe("NightCap run record", () => {
  const record: NightCapRunRecord = {
    schemaVersion: 1,
    runId: "run-1",
    startedAt: "2026-12-25T22:00:00.000Z",
    stoppedAt: "2026-12-26T06:00:00.000Z",
    extensionVersion: "0.4.1",
    stopReasonCode: "time-limit",
    consumedCredits: 8.25,
    interventions: 2,
    checkpoints: 4,
  };

  test("要約は完了済み実行の数値記録だけから作る", () => {
    const summary = formatRunSummary(record);
    expect(summary).toContain("NightCap 0.4.1");
    expect(summary).toContain("Stop reason: time-limit");
    expect(summary).toContain("Saved credits: 8.25");
    expect(summary).toContain("Interventions: 2");
    expect(summary).not.toContain(record.runId);
  });

  test("互換報告URLへMorning Report本文やパスを入れない", () => {
    const withPrivateText = { ...record, reportText: "C:\\private\\workspace\\morning-report.md" };
    const url = new URL(compatibilityIssueUrl(withPrivateText, "1.147.0", "win32"));
    expect(url.searchParams.get("template")).toBe("nightcap-compatibility.yml");
    expect(url.searchParams.get("stop_reason")).toBe("time-limit");
    expect(url.searchParams.get("consumed_credits")).toBe("8.25");
    expect(url.searchParams.get("interventions")).toBe("2");
    expect(url.searchParams.get("checkpoints")).toBe("4");
    expect(url.toString()).not.toContain("morning-report");
    expect(url.toString()).not.toContain("private");
  });

  test("サーキットブレーカーはcheckpoint前にChatをキャンセルする", () => {
    const extension = readFileSync(path.resolve(import.meta.dir, "..", "src", "eien", "extension.ts"), "utf8");
    const cancel = extension.indexOf('await vscode.commands.executeCommand("workbench.action.chat.cancel")');
    const checkpointAtStop = extension.indexOf('saveCheckpoint(interventions + 1, "stop")');
    expect(cancel).toBeGreaterThan(-1);
    expect(checkpointAtStop).toBeGreaterThan(cancel);
  });
});

describe("eien credit circuit breaker", () => {
  test("開始前からあったリクエストは開始後の増分だけを数える", () => {
    const baseline = snapshotSessionCredits({
      requests: [
        { requestId: "existing", copilotCredits: 4 },
        { requestId: "without-credits" },
      ],
    });

    const consumed = calculateSessionCreditDelta({
      requests: [
        { requestId: "existing", copilotCredits: 4.75 },
        { requestId: "without-credits" },
        { requestId: "new", copilotCredits: 2.25 },
      ],
    }, baseline);

    expect(consumed).toBe(3);
  });

  test("新規リクエストのクレジットが未確定でも既知の消費量は保持する", () => {
    const consumed = calculateSessionCreditDelta({
      requests: [
        { requestId: "complete", copilotCredits: 1.5 },
        { requestId: "streaming", modelState: { value: 0 } },
      ],
    }, {});

    expect(consumed).toBe(1.5);
  });

  test("開始直後のリクエストを基準取得中に保存しても全量を数える", () => {
    const consumed = calculateSessionCreditDelta({
      requests: [
        { requestId: "existing", timestamp: 99, copilotCredits: 4.5 },
        { requestId: "race", timestamp: 100, copilotCredits: 2 },
      ],
    }, { existing: 4, race: 2 }, 100);

    expect(consumed).toBe(2.5);
  });

  test("小数の予算も上限到達で遮断する", () => {
    expect(isBudgetReached(2.49, 2.5)).toBe(false);
    expect(isBudgetReached(2.5, 2.5)).toBe(true);
  });

  test("開始後に完了したがクレジット値がないリクエストを失敗安全に検出する", () => {
    const requests = { requests: [
      { timestamp: 99, modelState: { value: 1 } },
      { timestamp: 100, modelState: { value: 0 } },
      { timestamp: 101, modelState: { value: 1 } },
      { timestamp: 102, modelState: { value: 1 }, copilotCredits: 1.25 },
    ] };

    expect(hasUnmeasuredCompletedRequest(requests, 100)).toBe(true);
    expect(hasUnmeasuredCompletedRequest({ requests: requests.requests.filter((request) => request.timestamp !== 101) }, 100)).toBe(false);
  });
});
