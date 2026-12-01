# Mempressor

Mempressor monitors the working set used by VS Code on Windows and can trim inactive physical pages with a status bar click.

The extension runs a small native Rust helper that calls the Windows `EmptyWorkingSet` API. By default it targets only the process tree for the current VS Code window. It does not terminate processes, restart extension hosts, close editors, or reduce committed memory usage.

## Features

- Live status bar display of VS Code working set memory
- One-click working set compression
- Current-window scope by default
- Optional all-VS-Code-windows scope
- Optional threshold-based compression
- Optional compression after the window remains unfocused
- Cooldown and cross-window lock to prevent repeated operations
- Per-process access failure reporting

## Commands

- `Mempressor: Compress VS Code Working Set`
- `Mempressor: Refresh Memory Status`
- `Mempressor: Show Status Log`

## Settings

| Setting | Default | Description |
| --- | --- | --- |
| `mempressor.enabled` | `true` | Enables status monitoring. |
| `mempressor.scope` | `currentWindow` | Uses the current window process tree. Set `all` only when all VS Code windows should be targeted. |
| `mempressor.pollingIntervalSeconds` | `15` | Status polling interval. Minimum 5 seconds. |
| `mempressor.autoCompressThresholdMb` | `0` | Automatically compresses above this MB value. Zero disables it. |
| `mempressor.trimOnWindowBlur` | `false` | Enables compression after the window remains unfocused. |
| `mempressor.blurDelaySeconds` | `3` | Unfocused delay before compression. |
| `mempressor.cooldownSeconds` | `300` | Cooldown between automatic operations. |
| `mempressor.showNotifications` | `true` | Shows automatic operation messages. |

## Important behavior

Working set is the physical memory currently resident for the processes. Trimming it asks Windows to return unused resident pages; it does not free heap objects or guaranteed reduce overall commit, page file, or future allocations. A process can page the removed memory back in, so frequent trimming may cause page faults and temporary UI pauses.

Automatic compression is disabled by default. Start with manual compression and use a larger polling interval and cooldown when enabling automatic modes.

## Requirements

- Windows 10 or Windows 11
- x64 or arm64 VS Code

## Privacy

Mempressor does not send data off the machine. It reads process IDs, parent process IDs, executable names, and working set counters for VS Code process trees. It does not inspect document contents, source code, command lines, environment variables, or network activity.

