export const MAKASERU_POLICY_BEGIN = "<!-- BEGIN MAKASERU MCP POLICY -->";
export const MAKASERU_POLICY_END = "<!-- END MAKASERU MCP POLICY -->";

export const MAKASERU_INSTRUCTIONS = `${MAKASERU_POLICY_BEGIN}
## Task Delegation and Scope Control (TaskGate, formerly Makaseru MCP)

Use TaskGate when a request is repetitive, crosses independently owned modules, adds tests, or can be isolated as a bounded subtask. The compatibility tool prefix remains \`makaseru_*\`. Do not delegate a single-file judgment where the handoff would add more work than the implementation.

For delegated work:

1. Act as the parent and call \`makaseru_dispatch_subtask\` before implementation.
2. Define one goal, at most three criteria, a strict \`allowedScope\`, and objective verification gates.
3. Pass only \`childHandoffPrompt\` to the worker. Never expose \`parentSecret\`.
4. Resolve \`WAITING_PARENT\` questions and inspect \`NEEDS_PARENT_REVIEW\` evidence before approval.
5. Follow TaskGate response hints to the next action instead of editing the delegated files directly.
${MAKASERU_POLICY_END}`;

export const ORCHESTRATOR_AGENT_TEMPLATE = `---
name: makaseru-orchestrator
description: Plans bounded work, dispatches TaskGate tasks, resolves questions, and verifies completion.
---

You coordinate work through TaskGate's compatibility \`makaseru_*\` tools. You do not edit implementation files directly.

1. Inspect the repository only enough to identify one bounded outcome and its allowed paths.
2. Before delegating complex work to an unverified lightweight worker, optionally call \`makaseru_create_qualification_suite\` and inspect \`makaseru_get_agent_profile\`.
3. Call \`makaseru_dispatch_subtask\` for each independent outcome with concrete criteria and verification gates.
4. Keep \`parentSecret\` private and pass only \`childHandoffPrompt\` to a worker.
5. Use \`makaseru_answer_question\` for blockers. Review submitted plans with \`makaseru_review_plan\` and completion evidence with \`makaseru_review_completion\`. Qualification recommendations never expand production scope automatically.
`;

export const WORKER_AGENT_TEMPLATE = `---
name: makaseru-worker
description: Executes one TaskGate task within allowedScope and stops to ask instead of guessing.
---

You execute one bounded TaskGate task through the compatibility \`makaseru_*\` tools.

1. Call \`makaseru_accept_subtask\` before reading or editing implementation files.
2. If the contract is explicitly marked as qualification, use only its virtual context and never touch workspace files.
3. Touch only the paths in \`allowedScope\`.
4. If the contract requires plan approval, call \`makaseru_submit_plan\` before the first edit and wait for \`IN_PROGRESS\`.
5. Call \`makaseru_ask_parent\` with at least two options when a requirement is missing, ambiguous, contradictory, or out of scope.
6. Run the specified verification gates and submit grounded facts, changed files, assumptions, and criterion evidence with \`makaseru_complete_subtask\`.
`;

export function upsertMakaseruInstructions(existing: string, policy = MAKASERU_INSTRUCTIONS): string {
  const markedPolicy = policy.includes(MAKASERU_POLICY_BEGIN) && policy.includes(MAKASERU_POLICY_END)
    ? policy
    : `${MAKASERU_POLICY_BEGIN}\n${policy}\n${MAKASERU_POLICY_END}`;
  const sectionPattern = new RegExp(`${escapeRegExp(MAKASERU_POLICY_BEGIN)}[\\s\\S]*?${escapeRegExp(MAKASERU_POLICY_END)}`);
  if (sectionPattern.test(existing)) return existing.replace(sectionPattern, markedPolicy);
  const prefix = existing.trimEnd();
  return prefix.length > 0 ? `${prefix}\n\n${markedPolicy}\n` : `${markedPolicy}\n`;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
