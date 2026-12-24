[![Visual Studio Marketplace](https://img.shields.io/badge/Visual%20Studio%20Marketplace-ShunsukeF.teraterm--mcp-blue?logo=visualstudiocode)](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.teraterm-mcp) [![GitHub](https://img.shields.io/badge/GitHub-vscode--chat--tools-181717?logo=github)](https://github.com/furukawa658/vscode-chat-tools) [![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](https://github.com/furukawa658/vscode-chat-tools/blob/main/LICENSE)

# TERATERM-X-RAY

[English](https://github.com/furukawa658/vscode-chat-tools/blob/main/extensions/teraterm-mcp/README.md) | [日本語](https://github.com/furukawa658/vscode-chat-tools/blob/main/extensions/teraterm-mcp/README.ja.md) | [简体中文](https://github.com/furukawa658/vscode-chat-tools/blob/main/extensions/teraterm-mcp/README.zh-CN.md) | [Español](https://github.com/furukawa658/vscode-chat-tools/blob/main/extensions/teraterm-mcp/README.es.md)

面向需要通过 Tera Term 检查和操作网络设备、服务器或串口控制台的 AI agent。TERATERM-X-RAY 在连接前检查会话请求，并在命令到达目标设备前返回带规则 ID 的确定性安全结果。

Tera Term 没有供外部控制的官方 API。本扩展使用临时 TTL 宏和 `ttpmacro.exe`，并将已屏蔽的会话日志返回给 Copilot Chat。agent 的工具调用和目标访问权限仍由人类批准。

## 快速开始

1. 安装扩展：

   ```powershell
   code --install-extension ShunsukeF.teraterm-mcp
   ```

2. 安装 Tera Term 5 或 4.106+。如果 `ttpmacro.exe` 不在标准目录中，请设置 `teraterm-mcp.ttpmacroPath`。
3. 将 SSH 密码登录注册到 Windows 凭据管理器。AI agent 只能看到条目名称：

   ```powershell
   cmdkey /generic:TeraTermMCP:router1 /user:admin /pass:<password>
   ```

在 Copilot Chat 中请求：“使用凭据 router1 预检 192.0.2.10，并执行 `show version`。”

## 使用前后

| 使用前 | 使用 TERATERM-X-RAY 后 |
| :--- | :--- |
| 到执行时才发现目标地址或命令无效。 | `preflight_teraterm_session` 在不连接目标的情况下检查端点、命令、加密方式和凭据。 |
| 破坏性命令可能进入终端自动化。 | 阻止重启、擦除、关机、删除及其常见 shell 链式变体。 |
| 凭据可能出现在会话日志中。 | 返回日志时将已知秘密替换为 `********`。 |

## MCP 工具

| 工具 | 结果 |
| :--- | :--- |
| `preflight_teraterm_session` | 连接前验证目标和命令，返回 `ready`、`ready-with-warnings` 或 `blocked` 及规则 ID。 |
| `list_serial_ports` | 列出本机 COM 端口。 |
| `list_saved_credentials` | 列出 `TeraTermMCP:<名称>` 的条目名和用户名，不返回密码。 |
| `run_teraterm_session` | 通过 SSH、Telnet 或串口连接，顺序执行命令并返回已屏蔽日志和状态。 |

## 预检规则

| 规则 | 级别 | 条件 |
| :--- | :--- | :--- |
| `TTX-001` | 错误 | 包含破坏性命令、换行或控制字符。 |
| `TTX-002` | 警告 | 选择未提供传输加密的 Telnet。 |
| `TTX-003` | 警告 | 选择 SSH 但未指定已保存的凭据。 |
| `TTX-004` | 错误 | 主机、端口、COM 端口、波特率或凭据名称无效。 |

## 安全与隐私

- 密码仅在执行时从 Windows 凭据管理器读取，不保存到扩展设置中。
- 只能列出或读取以 `TeraTermMCP:` 开头的凭据。
- 校验主机名、用户名和凭据名，并转义 TTL 字符串以防宏注入。
- 检查 `;`、`&&`、`||`、`|` 和命令替换标记之后的危险命令。
- 每次运行后删除临时宏和日志；超时时终止 Tera Term 进程树。
- 返回日志时去除 ANSI 终端序列并屏蔽已知秘密。

## 要求与限制

- 仅支持 Windows。
- 需要 Tera Term 5 或 4.106+ 以及 `ttpmacro.exe`。
- Tera Term 通过宏命令行参数接收密码，因此 SSH 密码不能包含空白。请使用专用低权限账户。
- 工具调用可以操作真实设备和服务器。批准前应检查请求和预检结果。
- 本扩展不提供无人值守审批，也不会更改目标设备的访问授权。

## 配置

| 设置 | 默认值 | 用途 |
| :--- | :--- | :--- |
| `teraterm-mcp.ttpmacroPath` | 空 | `ttpmacro.exe` 的绝对路径；为空时搜索 Tera Term 标准安装目录。 |

## 支持

请在 [GitHub Issues](https://github.com/furukawa658/vscode-chat-tools/issues) 报告问题。许可证为 [MIT](https://github.com/furukawa658/vscode-chat-tools/blob/main/LICENSE)。
