# Tera Term MCP

[English](https://github.com/furukawa658/vscode-chat-tools/blob/main/extensions/teraterm-mcp/README.md) | [日本語](https://github.com/furukawa658/vscode-chat-tools/blob/main/extensions/teraterm-mcp/README.ja.md) | [简体中文](https://github.com/furukawa658/vscode-chat-tools/blob/main/extensions/teraterm-mcp/README.zh-CN.md) | [Español](https://github.com/furukawa658/vscode-chat-tools/blob/main/extensions/teraterm-mcp/README.es.md)

让 Copilot Chat 通过 **Tera Term** 操作网络设备、服务器和串口控制台，并保持人工在环（AI-IN-THE-LOOP）。

Tera Term 没有供外部控制的官方 API。本扩展使用其受支持的自动化方式：临时生成 TTL 宏，用 `ttpmacro.exe` 执行，读取会话日志，屏蔽敏感信息后返回给智能体。

## 工具

| 工具 | 功能 |
| :--- | :--- |
| `list_serial_ports` | 列出本机的 COM 端口（只读）。 |
| `list_saved_credentials` | 列出 Windows 凭据管理器中的 `TeraTermMCP:<名称>` 条目，不返回密码。 |
| `run_teraterm_session` | 通过 SSH、Telnet 或串口连接，按顺序执行命令，返回已屏蔽的日志和状态（`ok`、`connect_failed`、`command_timeout`）。 |

## 设置

1. 安装 Tera Term 5（或 4.106 以上）。扩展会搜索标准安装目录，否则请设置 `teraterm-mcp.ttpmacroPath`。
2. 一次性注册 SSH 登录凭据。AI 只能看到名称：

   ```powershell
   cmdkey /generic:TeraTermMCP:router1 /user:admin /pass:<密码>
   ```

3. 在 Copilot Chat 中提问，例如：“使用凭据 router1 连接 192.0.2.10 并执行 `show version`。”

## 安全措施

- 密码在运行时从凭据管理器读取，不保存到设置中，返回的日志中以 `********` 替换。
- 只能读取以 `TeraTermMCP:` 开头的凭据。
- 校验主机、用户和凭据名称，并转义 TTL 字符串以防宏注入。
- 拦截 `reload`、`write erase`、`shutdown`、`rm -rf` 等命令，包括 `;`、`&&`、`||`、`|` 之后的部分。
- 每次运行后删除临时宏和日志；超时时终止整个 Tera Term 进程树。

## 限制

- 仅支持 Windows。不支持含空白字符的密码。
- 密码会作为临时宏中的命令行参数传给 `ttpmacro`，请使用专用的低权限账户。

## 许可证

MIT
