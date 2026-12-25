# Moving agent hooks to the Copilot harness

The Local agent harness uses a separate hook contract from the Copilot harness. Reusing a configuration file does not prove that an existing script receives the same event shape or tool names.

## What changed

Copilot `preToolUse` events use camel-case `toolName` and `toolArgs`. A command hook returns a top-level decision such as:

```json
{
  "permissionDecision": "deny",
  "permissionDecisionReason": "Manual review is required."
}
```

The same shell script can no longer assume PascalCase events or Claude-style names such as `Read`, `Write`, and `Edit`. Start a real Copilot session and verify the event before relying on a migrated hook.

## Migration checklist

1. Select Copilot in the session target control.
2. Select the official Copilot event name, `preToolUse`.
3. Update tool-name matchers and argument extraction.
4. Keep diagnostics on standard error and return one final JSON object on standard output.
5. Test a denial, a no-decision response, a command error, and a timeout separately.
6. Repeat the test in remote or container execution hosts where Node.js, paths, and user folders differ.
7. Check duplicate commands across user, repository, agent, and plugin hook sources.

## Bundle a hook as a plugin

An Agent Plugin can keep its hook and supporting script together:

```text
plugin/
  plugin.json
  com.github.copilot/hooks/hooks.json
  scripts/review-tool.cjs
```

Reference the script with `${PLUGIN_ROOT}` rather than an installed cache path. The plugin directory should contain no writable runtime state; store aggregate state under the Copilot home or plugin data area.

Agent Guardians follows this structure and also provides the same hook through the `ShunsukeF.shintoghi` VS Code extension. Install the extension for all five Guards, or install the `agent-guardians` Agent Plugin for portable hook enforcement.
