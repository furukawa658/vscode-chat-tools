const SAFE_APPROVAL_LABELS = new Set(["allow", "approve", "accept", "continue"]);

export function isSafeApprovalLabel(label: string): boolean {
  return SAFE_APPROVAL_LABELS.has(label.trim().toLowerCase());
}

export function shouldSendContinuation(active: boolean, clicked: boolean, sameRun = true): boolean {
  return active && sameRun && !clicked;
}

export function formatStopReport(reason: string, consumed: number, interventions: number): string {
  return `${reason} 消費=${consumed.toFixed(2).replace(/\.00$/, "").replace(/(\.\d)0$/, "$1")} 介入=${interventions}`;
}
