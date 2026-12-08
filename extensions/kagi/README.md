[![Marketplace](https://vsmarketplacebadges.dev/version/ShunsukeF.kagi-secret-guard.svg)](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.kagi-secret-guard) [![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://github.com/furukawa658/vscode-chat-tools/blob/main/LICENSE)

# Kagi: Secret guard for AI agents

For AI coding agents that inspect repository files containing API keys, credentials, private keys, or personal data, and for developers who must review the same work locally. Kagi replaces sensitive values with typed placeholders before tool output reaches the agent, then restores registered placeholders during guarded local writes.

[Japanese](README.ja.md)

> No demo media is published yet.

## Quick start

1. Install `ShunsukeF.kagi-secret-guard` and open a trusted local workspace in VS Code 1.105.0 or later.
2. Approve the **Kagi Secret Guard MCP** server in Copilot Chat or another MCP client that supports VS Code MCP providers.
3. Ask the agent to use `kagi_read_file` instead of reading a sensitive file directly. Review the returned `{{KAGI:TYPE:NN}}` placeholders.

For a one-time human check, run **Kagi: Audit Workspace for Unsealed Secrets**. The audit returns file paths, counts, and rule types, never the matched values.

## Before and after

| Agent work without Kagi | Agent work with Kagi |
| --- | --- |
| A raw API key or customer email can be returned in file content. | `kagi_read_file` returns a typed placeholder while keeping the surrounding code or configuration readable. |
| Manual redaction can break tests and saved configuration. | `kagi_write_file` restores only placeholders that exist in the current local vault. |
| A debugging command can expose secrets in standard output. | `kagi_exec_command` is disabled by default; when enabled and allowlisted, it starts no shell and re-seals stdout and stderr. |

## MCP tools

| Tool | Behavior |
| --- | --- |
| `kagi_read_file` | Reads one UTF-8 workspace file, seals supported credentials and PII, and returns typed placeholders. |
| `kagi_write_file` | Restores registered placeholders and writes atomically. Unknown or forged placeholders stop the write. |
| `kagi_exec_command` | Starts one explicitly allowlisted executable without a shell, then seals stdout and stderr before returning them. |
| `kagi_audit_workspace` | Reports file paths, finding counts, and rule types without returning matched values. |

## VS Code commands

- **Kagi: Toggle Editor Ghost Masking** hides sensitive lines in the active editor for local screen sharing.
- **Kagi: Audit Workspace for Unsealed Secrets** scans a bounded number of text files.
- **Kagi: Purge Local Secret Vault** permanently removes local placeholder mappings after modal confirmation. Restart the Kagi MCP server afterward.

## Custom rules

Kagi includes built-in rules for common AI and cloud keys, GitHub and Slack tokens, JWTs, database URIs, private-key blocks, environment-style key-value secrets, email addresses, Japanese phone numbers, and private IPv4 addresses.

Add project-specific exact exclusions or bounded regular expressions in `.kagi.json`:

```json
{
  "extraRules": [
    {
      "type": "INTERNAL_TENANT_ID",
      "regex": "\\bTNT-[0-9]{8}\\b"
    }
  ],
  "allowlist": [
    "dummy-test-key"
  ]
}
```

Custom types and regular expressions are validated. To avoid regular-expression denial of service, custom rules allow at most one variable repetition and reject nested repetition, backreferences, lookarounds, and large quantifier bounds. Input, files, audit counts, command arguments, command time, and output size are bounded.

## Storage and privacy

Kagi stores placeholder mappings in `.vscode/kagi.vault.enc`. The complete vault is encrypted with AES-256-GCM before it reaches disk. The 256-bit workspace key is stored in the VS Code `SecretStorage` and passed only to the local Kagi MCP process.

Kagi does not include telemetry and its current implementation contains no cloud API call. The extension is disabled in untrusted and virtual workspaces. The vault file is not included in the VSIX, and Kagi adds the vault pattern to existing `.gitignore` and `.copilotignore` files. Restored files are created with owner-only permissions on Unix systems; Windows access control still depends on the workspace folder ACLs.

The encrypted vault is not a backup or a password manager. Purging it makes existing placeholders impossible to restore. Restrict local access to the workspace and VS Code profile, because an attacker with access to both the profile secret storage and vault can decrypt the mapping.

## Command execution is opt-in

Command execution is disabled by default. A command runs only when all three conditions hold:

- `kagi.commandExecution.enabled` is `true`.
- The exact executable appears in `kagi.commandExecution.allowlist`.
- The tool input sets `confirmed` to `true` after the MCP host obtains approval.

Commands run with `shell: false`; Kagi does not invoke a shell parser. The child receives no `KAGI_VAULT_KEY` environment variable. stdout and stderr are capped and sealed before the MCP result is returned. Review the executable and arguments carefully before allowing execution.

## Requirements and limits

- VS Code 1.105.0 or later and a trusted local workspace.
- The initial release supports the first workspace folder in a multi-root window.
- Files larger than 2 MB, binary files, workspace path escapes, symlink or junction escapes, and unknown placeholders are rejected.
- An allowlisted program can access values restored into its arguments. Restored values can still appear in the local process list or program-side persistent logs; use a program-specific secure input mechanism when available.
- Pattern-based detection is not a formal proof. Review false negatives for proprietary or previously unseen secret formats.

## Support

Report issues at [GitHub Issues](https://github.com/furukawa658/vscode-chat-tools/issues). License: MIT.
