# Mempressor - VS Code Working Set Optimizer

Trim inactive VS Code memory in one click on Windows and keep your editor session open.

When VS Code starts feeling heavy, Mempressor asks Windows to release inactive resident pages from the current window's process tree. Your editors stay open and no window reload or restart is required.

## Try it in 10 seconds

1. Install Mempressor on Windows.
2. Check the current VS Code working set in the status bar.
3. Click the memory indicator to trim inactive resident pages for the active window.

> Start with the default manual mode. Automatic compression is disabled out of the box.

## Why install Mempressor

- **One-click compression**: trim the current VS Code window without closing editors
- **Always-visible status**: watch the current working set directly in the status bar
- **Focused by default**: target only the process tree for the current VS Code window
- **Lightweight native helper**: call the Windows `EmptyWorkingSet` API from a small Rust binary
- **Optional automation**: trigger compression by memory threshold or window inactivity
- **Collision protection**: use cooldowns and cross-window locking to prevent redundant runs
- **Built-in diagnostics**: inspect successful operations and access failures in the Output log

## Choose a mode

Manual mode is recommended for everyday use. Keep the current-window scope unless you intentionally need to target every running VS Code process.

| Mode | Recommended use | How it works |
| --- | --- | --- |
| **Manual (default)** | Everyday use | Click the status bar item or run the command when VS Code feels heavy |
| **Threshold** | Long sessions with heavy language servers | Compress when `mempressor.autoCompressThresholdMb` is exceeded |
| **Unfocused** | Multi-window workflows | Compress after the window stays unfocused for `mempressor.blurDelaySeconds` |

## What Mempressor does - and does not do

- **What it does**: asks Windows to release inactive resident pages (the working set) back to the operating system
- **What it does not do**: does not terminate processes, restart extension hosts, close editors, or guarantee a smaller heap
- **Important trade-off**: Windows pages released memory back in when it is needed; frequent or aggressive compression can increase page faults and cause brief stutters

Automatic compression is off by default. Prefer a generous polling interval and cooldown.

## Commands

- `Mempressor: Compress VS Code Working Set` - trim inactive pages immediately
- `Mempressor: Refresh Memory Status` - update the status bar reading now
- `Mempressor: Show Status Log` - open the Mempressor output log

## Settings

| Setting | Default | Description |
| --- | --- | --- |
| `mempressor.enabled` | `true` | Enable working set monitoring in the status bar |
| `mempressor.scope` | `currentWindow` | Target `currentWindow` (recommended) or every running VS Code window with `all` |
| `mempressor.pollingIntervalSeconds` | `15` | Status refresh interval in seconds; minimum `5` |
| `mempressor.autoCompressThresholdMb` | `0` | Compress above this working-set size in MB; `0` disables threshold automation |
| `mempressor.trimOnWindowBlur` | `false` | Compress after the window loses focus |
| `mempressor.blurDelaySeconds` | `3` | Delay in seconds before unfocused compression triggers; minimum `1` |
| `mempressor.cooldownSeconds` | `300` | Minimum interval between automatic operations in seconds; minimum `10` |
| `mempressor.showNotifications` | `true` | Show notifications for automatic compression results and errors |

## Requirements

- Windows 10 or Windows 11
- x64 or arm64 VS Code

Mempressor is not supported on macOS, Linux, or remote/WSL environments.

## Private by design

Mempressor runs locally and sends no data off the machine. It reads process IDs, parent process IDs, executable names, and working set counters for VS Code process trees. It does not inspect document contents, source code, command lines, environment variables, or network activity.

