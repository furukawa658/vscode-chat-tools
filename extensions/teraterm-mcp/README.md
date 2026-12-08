# Tera Term MCP

[English](https://github.com/furukawa658/vscode-chat-tools/blob/main/extensions/teraterm-mcp/README.md) | [日本語](https://github.com/furukawa658/vscode-chat-tools/blob/main/extensions/teraterm-mcp/README.ja.md) | [简体中文](https://github.com/furukawa658/vscode-chat-tools/blob/main/extensions/teraterm-mcp/README.zh-CN.md) | [Español](https://github.com/furukawa658/vscode-chat-tools/blob/main/extensions/teraterm-mcp/README.es.md)

Let Copilot Chat operate network gear, servers and serial consoles through **Tera Term**, with a human still in the loop.

Tera Term has no official API for outside control. This extension uses its supported automation path instead: it generates a temporary TTL macro, runs it with `ttpmacro.exe`, reads the session log, masks secrets, and returns the result to the agent.

## Tools

| Tool | What it does |
| :--- | :--- |
| `list_serial_ports` | Lists COM ports on this PC (read-only). |
| `list_saved_credentials` | Lists `TeraTermMCP:<name>` entries in Windows Credential Manager. Passwords are never returned. |
| `run_teraterm_session` | Connects over SSH, Telnet or serial, runs commands in order, and returns the masked log with a status (`ok`, `connect_failed`, `command_timeout`). |

## Setup

1. Install Tera Term 5 (or 4.106+). The extension searches the standard install folders; set `teraterm-mcp.ttpmacroPath` otherwise.
2. Register an SSH login once. The AI only sees the name:

   ```powershell
   cmdkey /generic:TeraTermMCP:router1 /user:admin /pass:<password>
   ```

3. Ask Copilot Chat, for example: "Run `show version` on 192.0.2.10 with credential router1."

## Safety

- Passwords are read from Credential Manager at run time, never stored in settings, and replaced with `********` in returned logs.
- Only `TeraTermMCP:`-prefixed credentials are readable.
- Host, user and credential names are validated; TTL strings are escaped to prevent macro injection.
- Commands such as `reload`, `write erase`, `shutdown` and `rm -rf` are blocked, including after `;`, `&&`, `||` or `|`.
- Temporary macro and log files are deleted after every run; on timeout the whole Tera Term process tree is terminated.

## Limits

- Windows only. Passwords containing whitespace are not supported.
- Tera Term sends the password to `ttpmacro` as a command-line argument inside the temporary macro; use a dedicated low-privilege account.

## License

MIT
