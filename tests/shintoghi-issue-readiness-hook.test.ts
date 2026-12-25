import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseShellCommand } from "../src/shintoghi/issue-readiness/command";
import { evaluateIssueHook, runIssueHook } from "../src/shintoghi/issue-readiness/hook";

const fixtures = join(import.meta.dir, "fixtures", "issue-readiness");
const draft = (file: string, variant = "raw") => JSON.parse(readFileSync(join(fixtures, file), "utf8")).variants[variant] as { title: string; body: string };

const root = mkdtempSync(join(tmpdir(), "issue-hook-"));
mkdirSync(join(root, ".git"));
mkdirSync(join(root, "drafts"));
writeFileSync(join(root, "ready.md"), draft("ready.json").body);
writeFileSync(join(root, "blocked.md"), draft("startup-environments.json").body);
writeFileSync(join(root, "review.md"), draft("signature-claim.json").body);
writeFileSync(join(root, "titled.md"), `---\ntitle: CSV出力の文字コードを変える\n---\n${draft("ready.json").body}`);
writeFileSync(join(root, "drafts", "ready.md"), draft("ready.json").body);
afterAll(() => rmSync(root, { recursive: true, force: true }));

const run = (command: string, toolName = "bash") => evaluateIssueHook({ toolName, toolArgs: { command }, cwd: root }, "linux");

describe("Issue Readiness hook", () => {
  test("denies a blocked body file with the missing items", () => {
    const decision = run('gh issue create --title "本番の移行" --body-file blocked.md');
    expect(decision.permissionDecision).toBe("deny");
    expect(decision.permissionDecisionReason).toContain("environment-missing");
  });

  test("returns no decision for a ready draft and asks when only review items remain", () => {
    expect(run('gh issue create --title "CSV" --body-file ready.md')).toEqual({});
    expect(run('gh issue create -t "在庫" -F review.md').permissionDecision).toBe("ask");
    expect(run("gh issue create --body-file titled.md")).toEqual({});
  });

  test("does not report a missing title when an edit keeps it", () => {
    expect(run("gh issue edit 12 --body-file ready.md")).toEqual({});
    expect(run("gh issue edit 12 --add-label bug")).toEqual({});
    expect(run('gh issue edit 12 --title "新しい題名"')).toEqual({});
  });

  test.each([
    'gh issue create --title t --body "本文"',
    "gh issue create --title t -b本文",
    "gh issue edit 3 --body=x",
    "gh issue create --title t",
    "gh issue new --title t --web",
    "gh issue create --title t --body-file ready.md --editor",
    "gh issue create --title t --body-file -",
    'gh issue create --title t --body-file "$FILE"',
    "gh issue create --title t --body-file missing.md",
    "cat x > ready.md && gh issue create --title t --body-file ready.md",
    "GH_HOST=github.example.com gh issue create --title t",
    "gh -R github.example.com/o/r issue create --title t",
    'bash -c "gh issue create --title t --body x"',
    'url=$(gh issue create --title t --body x)',
    "bash <<'EOF'\ngh issue create --title t --body x\nEOF",
    "if true; then gh issue create --title t; fi",
    'echo "$(gh issue create --title t --body x)"',
    'gh issue create --title "unterminated --body-file ready.md',
    "env GH_TOKEN=x /usr/bin/gh issue create --title t",
    "gh issue edit $(echo 5) --body x",
    "gh issue edit `echo 5` --body x",
    'cat <<<"x"\ngh issue create --title t --body y',
    "(cd drafts); gh issue create --title t --body-file ready.md",
    "cd drafts || gh issue create --title t --body-file ready.md",
    'gh issue create --title "$(cp blocked.md ready.md)" --body-file ready.md',
    'gh issue edit 5 "${args[@]}"',
    "wsl gh issue create --title t",
    "timeout 30 gh issue create --title t",
    "f(){ gh issue create --title t --body x; }; f",
  ])("denies %s", (command) => {
    expect(run(command).permissionDecision).toBe("deny");
  });

  test.each([
    "if ($?){ gh issue create -t x -b y }",
    "foreach ($n in 1..3){ gh issue create -t x -b y }",
    "try{ gh issue create -t x -b y }catch{}",
    "1..2 | %{gh issue create -t x -b y}",
  ])("denies PowerShell blocks without spaces: %s", (command) => {
    expect(run(command, "powershell").permissionDecision).toBe("deny");
  });

  test.each([
    ["powershell", "$env:GH_PAGER='cat'; gh issue create -t CSV --body-file ready.md"],
    ["powershell", "$ErrorActionPreference = 'Stop'; gh issue create -t CSV -F ready.md"],
    ["powershell", "[Console]::OutputEncoding = [System.Text.Encoding]::UTF8; gh issue create -t CSV -F ready.md"],
    ["powershell", "try { gh issue create -t CSV -F ready.md } catch { throw }"],
    ["powershell", "$env:PATH += ';C:\\gh'; gh issue create -t CSV -F ready.md"],
    ["powershell", "$env:GH_TOKEN = $env:MY_TOKEN; gh issue create -t CSV -F ready.md"],
    ["powershell", "$doc=@'\nIt's an example:\ngh issue create --title x --body hi\n'@\nSet-Content README.md $doc"],
    ["powershell", "gh issue create -t CSV -F ready.md --assignee '@me' --label \"a[*]\""],
    ["bash", "GH_PAGER=cat gh issue create -t CSV -F ready.md --assignee @me"],
    ["bash", "gh issue edit 5 --add-assignee \"@me\""],
    ["bash", "git commit -m \"$(cat <<'EOF'\nfix: don't crash when gh issue create fails\nEOF\n)\""],
    ["bash", "gh pr create --title t --body \"$(cat <<'EOF'\nIt's about gh issue edit (part 1\nEOF\n)\""],
  ])("accepts %s: %s", (toolName, command) => {
    expect(run(command, toolName)).toEqual({});
  });

  test("denies PowerShell splatting and launcher indirection", () => {
    expect(run("gh issue edit 5 @params", "powershell").permissionDecision).toBe("deny");
    expect(run("gh issue edit (Get-Id) --body x", "powershell").permissionDecision).toBe("deny");
    expect(run("Start-Process gh -ArgumentList 'issue','create'", "powershell").permissionDecision).toBe("deny");
    expect(run("if ($true) { gh issue create --title t }", "powershell").permissionDecision).toBe("deny");
  });

  test("scans front matter for credentials and stays within the hook timeout on large drafts", () => {
    const ready = draft("ready.json").body;
    writeFileSync(join(root, "meta.md"), `---\nnote: ghp_${"a1B2".repeat(9)}\n---\n${ready}`);
    expect(run("gh issue create -t CSV -F meta.md").permissionDecisionReason).toContain("secret-like-content");
    const keys = Array.from({ length: 40_000 }, (_, index) => `k${index}: 1`).join("\n");
    const rows = Array.from({ length: 20_000 }, (_, index) => `- item ${index} works`).join("\n");
    writeFileSync(join(root, "keys.md"), `---\n${keys}\n---\n## 完了条件\n${rows}\n## 確認方法\n${rows}\n`);
    const started = performance.now();
    run("gh issue create -t CSV -F keys.md");
    expect(performance.now() - started).toBeLessThan(5_000);
  }, 30_000);

  test("finishes quickly on pathological bodies", () => {
    writeFileSync(join(root, "spaces.md"), `# ${" ".repeat(500_000)}x\n${" ".repeat(500_000)}\n- ${"a ".repeat(300_000)}`);
    const started = performance.now();
    expect(run("gh issue create --title t --body-file spaces.md").permissionDecision).toBe("deny");
    expect(performance.now() - started).toBeLessThan(5_000);
  });

  test.each([
    "git status",
    "gh pr create --title t --body x",
    "gh issue list --search create",
    "gh issue create --help",
    "gh issue view 3",
    'echo "gh issue create --body x"',
    "grep -r 'gh issue create' docs",
    "cat <<EOF > notes.md\ngh issue create --body x\nEOF",
    "git commit -m 'document gh issue edit'",
    "# gh issue create --body x",
  ])("does not interfere with %s", (command) => {
    expect(run(command)).toEqual({});
  });

  test("handles PowerShell syntax and working directory changes", () => {
    expect(run(`& "C:\\Program Files\\GitHub CLI\\gh.exe" issue create --title t --body x`, "powershell").permissionDecision).toBe("deny");
    expect(run("$url = gh issue create --title t --body x", "powershell").permissionDecision).toBe("deny");
    expect(run("Set-Location drafts; gh issue create --title CSV --body-file ready.md", "powershell")).toEqual({});
    expect(run("cd drafts && gh issue create --title CSV --body-file ready.md")).toEqual({});
    expect(run("cd $dir; gh issue create --title CSV --body-file ready.md", "powershell").permissionDecision).toBe("deny");
    expect(run("$body = @'\ngh issue create --body x\n'@\nSet-Content a.md $body", "powershell")).toEqual({});
    expect(parseShellCommand("gh issue create `\n  --body-file ready.md", "powershell").invocations[0].bodyFile).toBe("ready.md");
  });

  test("ignores non-execution tools and accepts stringified or snake_case arguments", () => {
    expect(evaluateIssueHook({ toolName: "read_file", toolArgs: { command: "gh issue create" }, cwd: root })).toEqual({});
    expect(evaluateIssueHook({ toolName: "bash", toolArgs: JSON.stringify({ command: "gh issue create -t t" }), cwd: root }).permissionDecision).toBe("deny");
    const output = JSON.parse(runIssueHook(JSON.stringify({ tool_name: "run_in_terminal", tool_input: { command: "gh issue create -t t" }, cwd: root }), "linux"));
    expect(output.hookSpecificOutput.permissionDecision).toBe("deny");
  });

  test("respects the project policy switch", () => {
    const disabled = mkdtempSync(join(tmpdir(), "issue-hook-off-"));
    try {
      mkdirSync(join(disabled, ".git"));
      writeFileSync(join(disabled, ".agent-guardians.json"), JSON.stringify({ issueReadiness: { enabled: false } }));
      expect(evaluateIssueHook({ toolName: "bash", toolArgs: { command: "gh issue create -t t" }, cwd: disabled })).toEqual({});
    } finally {
      rmSync(disabled, { recursive: true, force: true });
    }
  });

  test("fails closed only for issue writes", () => {
    expect(runIssueHook("not json gh status")).toBe("{}");
    expect(JSON.parse(runIssueHook("broken gh issue create")).permissionDecision).toBe("deny");
  });

  test("runs as a bundled script with a dry run", async () => {
    const script = join(import.meta.dir, "..", "extensions", "shintoghi", "dist", "issue-readiness-hook.cjs");
    const dryRun = Bun.spawnSync(["node", script, "--dry-run", "gh issue create --title t --body x"], { cwd: root });
    expect(JSON.parse(dryRun.stdout.toString()).permissionDecision).toBe("deny");
    const piped = Bun.spawnSync(["node", script], { cwd: root, stdin: Buffer.from(JSON.stringify({ toolName: "bash", toolArgs: { command: "git status" }, cwd: root })) });
    expect(piped.stdout.toString()).toBe("{}");
    expect(piped.exitCode).toBe(0);
  }, 30_000);
});
