import { resolve } from "node:path";
import { findRepositoryRoot, readBodyFile } from "./body-file";
import { parseShellCommand, type GhIssueInvocation, type ShellDialect } from "./command";
import { analyzeIssue, formatFindings } from "./core";
import { splitFrontMatter } from "./parser";
import { loadProjectPolicy } from "./policy";
import { DEFAULT_POLICY, type IssueReadinessPolicy } from "./types";

export interface IssueHookEvent {
  toolName?: string;
  tool_name?: string;
  toolArgs?: unknown;
  tool_input?: unknown;
  cwd?: string;
}

export interface IssueHookDecision {
  permissionDecision?: "deny" | "ask";
  permissionDecisionReason?: string;
}

const PREFIX = "Agent Guardians Issue Readiness";
const EXECUTION_TOOL = /bash|shell|terminal|command|execute|run|pwsh/i;
export const ISSUE_WRITE_HINT = /\bgh(?:\.exe)?\b[\s\S]{0,200}?\bissue\b[\s\S]{0,200}?\b(?:create|new|edit)\b/i;

function record(value: unknown): Record<string, unknown> | undefined {
  if (typeof value === "string") {
    try {
      return record(JSON.parse(value) as unknown);
    } catch {
      return undefined;
    }
  }
  return typeof value === "object" && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}

function commandOf(args: Record<string, unknown> | undefined): string | undefined {
  if (!args) return undefined;
  const nested = record(args.input);
  for (const source of [args, nested]) {
    for (const key of ["command", "script", "cmd", "commandLine"]) {
      const value = source?.[key];
      if (typeof value === "string" && value.trim()) return value;
    }
  }
  return undefined;
}

function deny(reason: string): IssueHookDecision {
  return { permissionDecision: "deny", permissionDecisionReason: `${PREFIX}: ${reason}` };
}

function inspect(invocation: GhIssueInvocation, cwd: string, policy: IssueReadinessPolicy): IssueHookDecision {
  const editsText = invocation.title !== undefined || invocation.inlineBody || invocation.bodyFile !== undefined || invocation.editor || invocation.web;
  if (invocation.opaqueArguments) return deny("Arguments passed by splatting or array expansion cannot be inspected. Write the flags literally.");
  if (invocation.action === "edit" && !editsText) return {};
  if (invocation.inlineBody) return deny("--body cannot be fully inspected. Write the body to a file in the repository and pass --body-file.");
  if (invocation.bodyFile === undefined) {
    if (invocation.action === "edit" && !invocation.editor && !invocation.web) return {};
    return deny("Write the body to a file in the repository and pass it with --body-file (interactive, web, editor, and template input cannot be inspected).");
  }
  if (invocation.editor || invocation.web || invocation.template) return deny("--editor, --web, --template, and --recover can replace the inspected body. Use only --body-file.");
  if (invocation.bodyFile === "-") return deny("Standard input cannot be inspected. Pass a file path to --body-file.");
  if (invocation.bodyFileDynamic) return deny("The --body-file path uses a variable or wildcard. Pass a literal path.");
  if (invocation.priorCommands) return deny("Another command runs first and could change the body file. Run gh issue as a separate command.");
  if (invocation.cwdUnknown) return deny("The working directory cannot be determined. Run gh issue from the repository without a dynamic cd.");

  const file = readBodyFile(findRepositoryRoot(cwd), invocation.cwd ? resolve(cwd, invocation.cwd) : cwd, invocation.bodyFile);
  if ("error" in file) return deny(file.error);

  const { title: frontMatterTitle, body } = splitFrontMatter(file.text);
  const keepsTitle = invocation.action === "edit" && invocation.title === undefined;
  const ignoredRules = [...(policy.ignoredRules ?? []), ...(keepsTitle ? ["title-missing" as const] : [])];
  const { result } = analyzeIssue({
    title: invocation.title ?? frontMatterTitle ?? "",
    body,
    repositoryPath: ".",
    policy: { ...policy, ignoredRules },
  }, file.text);
  if (result.level === "blocked") {
    const count = result.findings.filter((finding) => finding.level === "blocker").length;
    return deny(`${count} blocker(s). Resolve them in the body file, then retry. Do not invent facts; ask the user.\n${formatFindings(result)}`);
  }
  if (result.level === "needs-human-review") {
    return { permissionDecision: "ask", permissionDecisionReason: `${PREFIX}: human review required before this issue is written.\n${formatFindings(result)}` };
  }
  return {};
}

export function evaluateIssueHook(event: IssueHookEvent, platform: NodeJS.Platform = process.platform): IssueHookDecision {
  const toolName = event.toolName ?? event.tool_name ?? "";
  if (!EXECUTION_TOOL.test(toolName)) return {};
  const command = commandOf(record(event.toolArgs ?? event.tool_input));
  if (!command) return {};

  const dialect: ShellDialect = /powershell|pwsh/i.test(toolName) ? "powershell"
    : /bash|zsh/i.test(toolName) ? "posix"
      : platform === "win32" ? "powershell" : "posix";
  const parsed = parseShellCommand(command, dialect);
  if (parsed.unparsable) return deny("The command could not be parsed safely. Run gh issue as a single, simple command with --body-file.");
  if (!parsed.invocations.length) return {};

  const cwd = event.cwd || process.cwd();
  const project = loadProjectPolicy(findRepositoryRoot(cwd));
  const policy = { ...DEFAULT_POLICY, ...project.policy };
  if (!policy.enabled) return {};

  const decisions = parsed.invocations.map((invocation) => inspect(invocation, cwd, policy));
  const selected = decisions.find((item) => item.permissionDecision === "deny") ?? decisions.find((item) => item.permissionDecision === "ask") ?? {};
  if (selected.permissionDecision && project.warning) {
    return { ...selected, permissionDecisionReason: `${selected.permissionDecisionReason}\n${project.warning}` };
  }
  return selected;
}

export function runIssueHook(input: string, platform: NodeJS.Platform = process.platform): string {
  try {
    const event = JSON.parse(input || "{}") as IssueHookEvent;
    const decision = evaluateIssueHook(event, platform);
    // VS Code の snake_case 入力は hookSpecificOutput を参照する
    if (decision.permissionDecision && event.tool_name !== undefined) {
      return JSON.stringify({ ...decision, hookSpecificOutput: { hookEventName: "PreToolUse", ...decision } });
    }
    return JSON.stringify(decision);
  } catch (error) {
    // 無関係なツールまで止めないよう、Issue書込みらしい入力だけを拒否する
    if (!ISSUE_WRITE_HINT.test(input)) return "{}";
    return JSON.stringify(deny(`inspection failed, so the command was not approved (${error instanceof Error ? error.name : "error"}).`));
  }
}

async function main(): Promise<void> {
  const dryRun = process.argv.indexOf("--dry-run");
  if (dryRun >= 0) {
    const command = process.argv[dryRun + 1] ?? "";
    const toolName = process.platform === "win32" ? "powershell" : "bash";
    process.stdout.write(`${runIssueHook(JSON.stringify({ toolName, toolArgs: { command }, cwd: process.cwd() }))}\n`);
    return;
  }
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) chunks.push(Buffer.from(chunk as Buffer));
  process.stdout.write(runIssueHook(Buffer.concat(chunks).toString("utf8")));
}

if (require.main === module) {
  void main().catch((error: unknown) => {
    process.stderr.write(`${PREFIX} hook failed: ${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  });
}
