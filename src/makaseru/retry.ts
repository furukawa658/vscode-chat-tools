export interface FailureClassification {
  retryable: string[];
  escalate: string[];
}

export interface RetryFeedback {
  attempt: number;
  maxAutoRetries: number;
  reasonCount: number;
  prompt: string;
}

export function classifyVerificationFailures(reasons: string[]): FailureClassification {
  const retryable = reasons.filter((reason) => reason.startsWith("GATE_CMD_FAILED: "));
  const commandOnly = retryable.length > 0 && retryable.length === reasons.length;
  return commandOnly
    ? { retryable, escalate: [] }
    : { retryable: [], escalate: [...reasons] };
}

export function createRetryFeedback(attempt: number, maxAutoRetries: number, reasons: string[]): RetryFeedback {
  const tail = reasons.map((reason) => reason.slice(-320)).join(" | ");
  return {
    attempt,
    maxAutoRetries,
    reasonCount: reasons.length,
    prompt: `Retry ${attempt} of ${maxAutoRetries}: rerun the same verification command after repairing the reported command failure. ${tail}`.slice(0, 780),
  };
}
