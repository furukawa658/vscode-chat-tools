![Mempressor - Memory & RAM Optimizer for Windows feature overview](https://raw.githubusercontent.com/furukawa658/vscode-chat-tools/main/extensions/mem-presser/media/readme/mem-presser-demo.gif)

Mempressor relieves VS Code memory pressure without interrupting the editing session.

# Mempressor - Memory & RAM Optimizer for Windows

[Install from the VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.mem-presser) · [Source and issues](https://github.com/furukawa658/vscode-chat-tools/issues)

## Quick start

```text
ext install ShunsukeF.mem-presser
```

1. Install the extension and reload VS Code if prompted.
2. Open a workspace and complete any VS Code trust or tool-approval prompt shown for this extension.
3. Open the Command Palette and run **Mempressor: Compress VS Code Working Set**.

Use Mempressor only on a supported local Windows VS Code window.

## Requirements and support

- VS Code 1.96.0 or later
- Bugs and requests: [GitHub Issues](https://github.com/furukawa658/vscode-chat-tools/issues)

[![Marketplace](https://vsmarketplacebadges.dev/version/ShunsukeF.mem-presser.svg)](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.mem-presser)
[![Installs](https://vsmarketplacebadges.dev/installs/ShunsukeF.mem-presser.svg)](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.mem-presser)
[![License](https://img.shields.io/github/license/furukawa658/vscode-chat-tools)](https://github.com/furukawa658/vscode-chat-tools/blob/main/LICENSE)
![Windows](https://img.shields.io/badge/platform-Windows-0078D4)

Reduce VS Code RAM pressure in one click without closing tabs, resetting your workspace, or restarting the editor.

Use Mempressor when language servers keep more RAM resident, VS Code feels sluggish after a long session, or you want to keep the current workspace open while Windows returns inactive pages to available memory.

## Try it in 10 seconds

1. Install Mempressor on Windows.
2. Check the live working set in the VS Code status bar.
3. Click the memory indicator.
4. Watch the status bar show the measured amount reclaimed, then hover over the indicator for the largest processes.

Automatic compression is disabled by default. Start in manual mode and enable automation only when it fits your workflow.

## What is new

- **Visible result**: after a trim, the status bar highlights the amount Windows actually reclaimed
- **Process breakdown**: hover to see up to five of the largest processes by measured working set
- **Smart Idle**: optionally trim after a period with no editor selection, document, or terminal activity
- **Safer defaults**: manual mode remains the default, with cooldowns shared by every automatic trigger

The reclaimed amount is measured after the operation and varies with the VS Code workload and Windows memory manager. Mempressor never promises that a fixed amount will be reclaimed.

## Use it for these situations

- TypeScript, Python, C#, or other language servers have accumulated resident memory
- A browser, container, database, or VM is running beside VS Code
- A window reload would interrupt the current debugging, terminal, or editor state
- You want a lightweight signal for which VS Code processes currently have the largest working sets

## Modes

| Mode | Default | Use case |
| --- | --- | --- |
| Manual | On | Click the status bar item when VS Code feels memory-heavy |
| Threshold | Off | Trim when the measured working set reaches `mempressor.autoCompressThresholdMb` |
| Unfocused window | Off | Trim after the window remains unfocused for `mempressor.blurDelaySeconds` |
| Smart Idle | Off | Trim after `mempressor.idleDelaySeconds` without editor, selection, or terminal activity |

## How it works

Mempressor uses a small native Windows helper to call `EmptyWorkingSet` for the selected VS Code process tree. Editors and child processes remain running. The status result reports process names, PIDs, and measured resident working sets; trimming returns before, after, and reclaimed byte counts.

Mempressor does not terminate processes, restart the extension host, close tabs, compact the JavaScript heap, or reload the window.

## Commands

- `Mempressor: Compress VS Code Working Set` - measure and trim inactive pages immediately
- `Mempressor: Refresh Memory Status` - refresh the status bar and process breakdown
- `Mempressor: Show Status Log` - open measured operation results and access errors

## Settings

| Setting | Default | Description |
| --- | --- | --- |
| `mempressor.enabled` | `true` | Enable monitoring and working-set operations |
| `mempressor.scope` | `currentWindow` | Target the current VS Code tree; use `all` only when needed |
| `mempressor.pollingIntervalSeconds` | `15` | Status refresh interval; minimum `5` |
| `mempressor.autoCompressThresholdMb` | `0` | Trim above this measured size; `0` disables threshold automation |
| `mempressor.trimOnWindowBlur` | `false` | Trim after the window loses focus |
| `mempressor.blurDelaySeconds` | `3` | Unfocused delay; minimum `1` |
| `mempressor.trimOnIdle` | `false` | Enable Smart Idle trimming |
| `mempressor.idleDelaySeconds` | `180` | Smart Idle delay; minimum `30` |
| `mempressor.cooldownSeconds` | `300` | Minimum delay between automatic operations |
| `mempressor.showNotifications` | `true` | Show automatic result and error notifications |

## Important trade-off

Windows can page released memory back when it is needed. Frequent or aggressive trimming can increase page faults and cause short pauses. Use generous idle, polling, and cooldown values; if the editor stutters, disable automatic modes and return to manual trimming.

## Requirements

- Windows 10 or Windows 11
- x64 or arm64 VS Code

macOS, Linux, remote workspaces, and WSL extension hosts are not supported.

## Private by design

Mempressor runs locally and sends no data off the machine. It reads PIDs, parent PIDs, executable names, and working-set counters for VS Code process trees. It does not inspect source code, document contents, command lines, environment variables, or network activity.
