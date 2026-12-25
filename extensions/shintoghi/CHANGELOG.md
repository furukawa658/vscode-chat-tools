# Changelog

## 2.1.0

- Add Boundary Guard as the sixth integrated Guard, powered by Yubisashi, with standalone-extension coexistence and a unified status action.
- Add boundary coverage, contract drift, and focused test commands plus the `agent-guardians.boundary` MCP provider.
- Add opt-in Copilot `preToolUse` and `postToolUse` enforcement for likely secret-file reads, destructive commands, and unchanged repeated failures.
- Add a one-time Secret Guard workspace audit prompt, aggregate defense reports, and shareable SVG report export without secret values or tool arguments.
- Ship an Agent Plugin with the same hook runtime and a repository policy file under the `hooks` key in `.agent-guardians.json`.
- Rename Context Guard's public MCP tools from `contexttrim_*` to `guard_context_*` while preserving the underlying runtime through a local proxy.
- Remove duplicate Reasoning and Decision language-model tool registration and expose each Guard through one MCP provider.
- Add Japanese command and setting localization, a Marketplace demo GIF, stronger secret-safety positioning, and expanded discovery keywords.

## 2.0.1

- Update the integrated Context Guard runtime from 2.0.2 to 2.0.3.

## 2.0.0

- Rebrand the extension as Agent Guardians while preserving the `ShunsukeF.shintoghi` Marketplace identifier for existing installations.
- Absorb Kagi Secret Guard into Agent Guardians and coordinate all five guards through one status UI.
- Replace the previous command, setting, MCP provider, and Language Model Tool names with the `agentGuardians.*`, `agent-guardians.*`, `reasoning_*`, `secret_*`, and `decision_review` surfaces.
- Replace separate Guard status items with one shared Agent Guardians status bar and action menu.
- Move the standalone Secret Guard out of the Marketplace publishing flow.

## 1.0.0

- Consolidate the original three integrated modules into the existing Marketplace extension.
- Preserve the Marketplace extension ID and move platform-specific packaging to the consolidated release.
