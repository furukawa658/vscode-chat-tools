[![Marketplace](https://vsmarketplacebadges.dev/version/ShunsukeF.eien.svg)](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.eien) [![Installs](https://vsmarketplacebadges.dev/installs/ShunsukeF.eien.svg)](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.eien) [![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://github.com/furukawa658/vscode-chat-tools/blob/main/LICENSE)

![NightCap starts a monitored run, resumes a stalled chat, and opens the morning report](https://raw.githubusercontent.com/furukawa658/vscode-chat-tools/main/extensions/eien/media/readme/eien-demo.gif)

An 18-second demonstration of a budgeted, checkpointed Copilot overnight run.

# NightCap: unattended Copilot task monitoring

NightCap, formerly **Eien**, keeps a stalled Copilot Chat task moving while enforcing a run credit budget and stopping limits.

For developers who can leave a task running but do not want to watch every stall, approval, or credit increase. NightCap saves rollback-ready Git checkpoints and produces one morning report with the stop reason and run totals.

[日本語版](https://github.com/furukawa658/vscode-chat-tools/blob/main/extensions/eien/README.ja.md)

## Quick start

1. Install with `ext install ShunsukeF.eien` and reload VS Code if prompted.
2. Open a trusted Git workspace, then run **NightCap: Start Overnight Monitoring** and enter this run's credit limit.
3. Review **NightCap: Open Morning Report**, or stop the run at any time with **NightCap: Stop Overnight Monitoring**.

## Before and after

| Without NightCap | With NightCap |
| --- | --- |
| A processing chat can stay quiet without a continuation prompt. | A confirmed processing-only stall receives one continuation prompt. |
| Work state is easy to lose before the morning. | Checkpoint #0 and each intervention are recorded under a dedicated ref. |
| Credit consumption and stopping conditions are unclear. | The run stops at its entered budget, time limit, or intervention limit. |
| Completion requires reconstructing the night from Chat and Git history. | One Morning Report records the stop reason, saved-credit delta, interventions, and checkpoints. |

## What NightCap does

| Feature | Behavior |
| --- | --- |
| Strict credit circuit breaker | Checks the saved `copilotCredits` delta every 15 seconds and cancels the active Chat at the entered run budget. |
| Resume stalled processing | Continues only when a Chat is still processing and has stopped updating. Finished conversations are left alone, and questions are written to `eien-questions.md` while Copilot moves to other work. |
| Rollback-ready records | Stores the start state as checkpoint #0, then saves intervention states under `refs/eien/checkpoint`. The work branch and normal index are not changed. |
| Controlled approval click | When explicitly enabled, clicks only a known one-time approval in the active VS Code window. `Allow Always` is excluded. |
| Automatic and manual stop | Stops at configured time and intervention limits, the run credit budget, or a manual stop, then saves one final checkpoint. |
| Local run record | Saves stop reason code, saved-credit total, intervention count, and checkpoint count under NightCap's global storage `runs` directory. |
| Protected restore | Restores saved snapshot files without changing the normal index, overwriting protected secret-like paths, or deleting extra files. |
| Morning Report | Opens one local report with start, intervention, checkpoint, and stop information. |

## Trust and limitations

- The Marketplace and internal IDs remain `ShunsukeF.eien`, `eien.*`, and `refs/eien/checkpoint` for compatibility. Only the public product name is NightCap.
- Checkpoints use a temporary index and do not modify the normal Git index or current work branch.
- Checkpoint #0 must succeed in every open Git workspace before monitoring starts. If `.git/index.lock` exists, the checkpoint is skipped and the run does not start.
- New checkpoints exclude likely secret paths such as `.env`, credential or secret files, private keys, certificate files, and credential stores, including staged and untracked files. `.env.example` is retained.
- Restore uses a temporary index and the same secret-path filter. It does not delete extra files or overwrite protected paths, including protected files present only in an older checkpoint.
- NightCap 0.4.0 and earlier checkpoint histories may contain secret-like files. Before sharing a repository, inspect `refs/eien/checkpoint`, rotate exposed credentials, then delete the local ref with `git update-ref -d refs/eien/checkpoint`. Review reflogs, clones, backups, and local retention before pruning unreachable objects.
- Linked worktrees keep separate `refs/worktree/eien/checkpoint` state while `refs/eien/checkpoint` remains as the compatibility alias. Concurrent writers use the old ref value; a stale writer stops instead of overwriting the newer checkpoint.
- The credit guard reads locally saved `copilotCredits`, not a live GitHub billing balance. An in-flight request can consume credits before the saved value is visible.
- Copilot Chat's save format is not documented by its publisher. If NightCap cannot read it, monitoring does not start or stops if already running.
- Approval clicking is off by default and requires OS accessibility access when enabled.

## Commands and settings

| Command | Purpose |
| --- | --- |
| `NightCap: Start Overnight Monitoring` | Select the per-run credit budget and start monitoring. |
| `NightCap: Stop Overnight Monitoring` | Stop the current run, save a final checkpoint, and record its totals. |
| `NightCap: Open Morning Report` | Open the local morning-report file. |
| `NightCap: Copy Last Run Summary` | Copy a privacy-bounded summary of the latest completed run. |
| `NightCap: Report Compatibility` | Open the Issue Form with numeric run totals and the stop reason code. |
| `NightCap: Review on Marketplace` | Open the NightCap review page. |
| `NightCap: Restore Last Checkpoint` | Restore saved paths while leaving protected and extra files untouched. |

| Setting | Default | Description |
| --- | --- | --- |
| `eien.idleSeconds` | 120 | Seconds without updates before a still-processing chat counts as stalled. |
| `eien.maxHours` | 8 | Maximum running time. |
| `eien.maxInterventions` | 20 | Maximum number of interventions. |
| `eien.autoClickApprovals` | `false` | Click a known approval through the OS accessibility API, then fall back to a continuation prompt. |

## Approval click prerequisites

| OS | Requirement |
| --- | --- |
| All | Set `"editor.accessibilitySupport": "on"` in VS Code. |
| Windows | No additional setup. NightCap uses PowerShell UI Automation. |
| macOS | Grant Visual Studio Code accessibility access in System Settings. |
| Linux | Install `python3-pyatspi` and `gir1.2-atspi-2.0`. On Wayland, start VS Code with `code --ozone-platform=x11` if access is blocked. |

## Related extensions

- [Tsugi](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.tsugi): hand off a long chat.
- [Ne](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.ne-memory): turn repeated corrections into reusable rules.
- [Copilot Chat Power Pack](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.vscode-chat-tools-pack): install the complete nine-extension workflow.

## Feedback and support

- [Rate or review NightCap](https://marketplace.visualstudio.com/items?itemName=ShunsukeF.eien&ssr=false#review-details)
- [Report a compatibility problem](https://github.com/furukawa658/vscode-chat-tools/issues/new?template=nightcap-compatibility.yml)
- [Star the repository](https://github.com/furukawa658/vscode-chat-tools)
- [Changelog](https://github.com/furukawa658/vscode-chat-tools/blob/main/extensions/eien/CHANGELOG.md)
- License: MIT
