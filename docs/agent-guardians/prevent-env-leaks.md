# Stop an AI coding agent from reading your `.env` file

An MCP tool can redact a secret after the file has been selected, but a generic file reader can bypass that tool. That distinction matters: tool instructions are not an enforcement boundary.

This guide shows the smallest working design for GitHub Copilot:

1. Run a `preToolUse` hook before the tool executes.
2. Inspect the tool name and file argument without sending either to a remote service.
3. Return a top-level `permissionDecision: "deny"` when the path looks secret-bearing.
4. Keep the denial reason useful and keep the secret value out of logs.

## Hook configuration

```json
{
  "version": 1,
  "hooks": {
    "preToolUse": [
      {
        "type": "command",
        "command": "node /absolute/path/to/copilot-hook.cjs",
        "timeoutSec": 10
      }
    ]
  }
}
```

The command hook reads one JSON object from standard input and writes one JSON object to standard output. Diagnostic text belongs on standard error.

## Example decision

```json
{
  "permissionDecision": "deny",
  "permissionDecisionReason": "Agent Guardians blocked reading a file likely to contain secrets. Use a guarded reader or review an explicit allowlist entry."
}
```

A denial is deterministic for the tool event covered by the hook. It does not create a complete sandbox. A shell command can encode or transform a file read, and a timeout can fall through to normal permissions. Keep credentials in a secret manager, restrict repository access, and review hook source before enabling it.

## Install the complete Guard set

Agent Guardians packages this hook, Secret Guard, Code Guard, Context Guard, Reasoning Guard, and Decision Guard in one VS Code extension. Install `ShunsukeF.shintoghi`, run the initial workspace audit, and enable Copilot Enforcement after reviewing the hook command.

The hook state stores command fingerprints and aggregate blocked counts. It does not store prompts, tool arguments, file contents, or secret values.

- Extension: [Agent Guardians on Visual Studio Marketplace](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.shintoghi)
- Source: [furukawa658/vscode-chat-tools](https://github.com/furukawa658/vscode-chat-tools/tree/main/extensions/shintoghi)
