[![Visual Studio Marketplace](https://img.shields.io/badge/Visual%20Studio%20Marketplace-ShunsukeF.teraterm--mcp-blue?logo=visualstudiocode)](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.teraterm-mcp) [![GitHub](https://img.shields.io/badge/GitHub-vscode--chat--tools-181717?logo=github)](https://github.com/furukawa658/vscode-chat-tools) [![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](https://github.com/furukawa658/vscode-chat-tools/blob/main/LICENSE)

# TERATERM-X-RAY

[English](https://github.com/furukawa658/vscode-chat-tools/blob/main/extensions/teraterm-mcp/README.md) | [日本語](https://github.com/furukawa658/vscode-chat-tools/blob/main/extensions/teraterm-mcp/README.ja.md) | [简体中文](https://github.com/furukawa658/vscode-chat-tools/blob/main/extensions/teraterm-mcp/README.zh-CN.md) | [Español](https://github.com/furukawa658/vscode-chat-tools/blob/main/extensions/teraterm-mcp/README.es.md)

For AI agents that need to inspect and operate network gear, servers, or serial consoles through Tera Term. TERATERM-X-RAY checks the requested session before connection and returns deterministic safety findings before any command reaches the target.

Tera Term has no official API for external control. This extension uses temporary TTL macros and `ttpmacro.exe`, then returns masked session logs to Copilot Chat. A human remains responsible for approving the agent's tool call and access to the target.

## Quick Start

1. Install the extension:

   ```powershell
   code --install-extension ShunsukeF.teraterm-mcp
   ```

2. Install Tera Term 5 or 4.106+. If `ttpmacro.exe` is outside the standard locations, set `teraterm-mcp.ttpmacroPath`.
3. Register an SSH password login in Windows Credential Manager. The agent sees only the entry name:

   ```powershell
   cmdkey /generic:TeraTermMCP:router1 /user:admin /pass:<password>
   ```

Ask Copilot Chat: "Preflight and run `show version` on 192.0.2.10 with credential router1."

## Before and After

| Before | With TERATERM-X-RAY |
| :--- | :--- |
| The agent tries a Tera Term session and discovers an invalid endpoint or blocked command during execution. | `preflight_teraterm_session` reports endpoint, command, encryption and credential findings without connecting. |
| Manual command construction exposes destructive operations to terminal automation. | A command guard rejects reload, erase, shutdown, deletion and common shell-chained variants. |
| Session automation can return credentials in raw terminal output. | Runtime logs replace configured secrets with `********`. |

## MCP Tools

| Tool | Result |
| :--- | :--- |
| `preflight_teraterm_session` | Validates the target and commands without connecting and returns `ready`, `ready-with-warnings`, or `blocked` with rule IDs. |
| `list_serial_ports` | Lists local COM ports. |
| `list_saved_credentials` | Lists `TeraTermMCP:<name>` entry names and user names. Passwords are never returned. |
| `run_teraterm_session` | Connects over SSH, Telnet or serial, runs commands in order, and returns a masked log with its session status. |

## Preflight Rules

| Rule | Severity | Condition |
| :--- | :--- | :--- |
| `TTX-001` | Error | A command is destructive or contains line/control characters. |
| `TTX-002` | Warning | Telnet is selected and transport encryption is unavailable. |
| `TTX-003` | Warning | SSH is selected without a saved credential entry. |
| `TTX-004` | Error | The host, port, COM port, baud rate, or credential name is invalid. |

## Safety and Privacy

- Passwords are read from Windows Credential Manager only at execution time and are not stored in extension settings.
- Only credential entries beginning with `TeraTermMCP:` can be listed or read.
- Host names, user names and credential names are validated, and TTL strings are escaped to prevent macro injection.
- Dangerous commands are checked after common separators such as `;`, `&&`, `||`, `|` and command substitution markers.
- Temporary macro and log files are deleted after each run. On timeout, the Tera Term process tree is terminated.
- Returned logs strip ANSI terminal sequences and mask known secrets.

## Requirements and Limits

- Windows only.
- Tera Term 5 or 4.106+ and its `ttpmacro.exe` are required.
- SSH password entries cannot contain whitespace because Tera Term receives the password through a macro command-line argument. Use a dedicated low-privilege account.
- Tool calls can operate real equipment and servers. Review every request and preflight result before approval.
- The extension does not provide an unattended approval path or change remote-device authorization.

## Configuration

| Setting | Default | Purpose |
| :--- | :--- | :--- |
| `teraterm-mcp.ttpmacroPath` | Empty | Absolute path to `ttpmacro.exe`; standard Tera Term install locations are searched when empty. |

## Support

Report problems at [GitHub Issues](https://github.com/furukawa658/vscode-chat-tools/issues). The extension is licensed under [MIT](https://github.com/furukawa658/vscode-chat-tools/blob/main/LICENSE).

## Feedback and support

- [Rate or review this extension](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.teraterm-mcp&ssr=false#review-details)
- [Report a problem](https://github.com/furukawa658/vscode-chat-tools/issues)
- [Star the repository](https://github.com/furukawa658/vscode-chat-tools)
