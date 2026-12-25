export type NightCapStopReasonCode =
  | "manual"
  | "time-limit"
  | "intervention-limit"
  | "credit-limit"
  | "credit-unmeasured"
  | "session-unreadable";

export interface NightCapRunRecord {
  schemaVersion: 1;
  runId: string;
  startedAt: string;
  stoppedAt: string;
  extensionVersion: string;
  stopReasonCode: NightCapStopReasonCode;
  consumedCredits: number | null;
  interventions: number;
  checkpoints: number;
}

export function formatRunSummary(record: NightCapRunRecord): string {
  const credits = record.consumedCredits === null ? "unavailable" : String(record.consumedCredits);
  return [
    `NightCap ${record.extensionVersion}`,
    `Stop reason: ${record.stopReasonCode}`,
    `Saved credits: ${credits}`,
    `Interventions: ${record.interventions}`,
    `Checkpoints: ${record.checkpoints}`,
  ].join("\n");
}

export function compatibilityIssueUrl(
  record: NightCapRunRecord,
  vscodeVersion: string,
  operatingSystem: string,
): string {
  const parameters = new URLSearchParams({
    template: "nightcap-compatibility.yml",
    title: `[NightCap] ${record.extensionVersion} ${record.stopReasonCode}`,
    extension_version: record.extensionVersion,
    vscode_version: vscodeVersion,
    operating_system: operatingSystem,
    stop_reason: record.stopReasonCode,
    consumed_credits: record.consumedCredits === null ? "unavailable" : String(record.consumedCredits),
    interventions: String(record.interventions),
    checkpoints: String(record.checkpoints),
  });
  return `https://github.com/furukawa658/vscode-chat-tools/issues/new?${parameters}`;
}
