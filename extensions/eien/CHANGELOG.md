# Changelog

## 0.4.1

- Save one local run record for each completed NightCap run, including the stop
  reason code, saved-credit total, intervention count, and checkpoint count.
- Exclude `.env`, credential, secret, key, and certificate paths from new
  checkpoints, including staged and untracked files.
- Preserve a safe previous checkpoint from the same worktree as the second
  parent of checkpoint #0, use worktree-scoped refs, and apply compare-and-swap
  updates to block concurrent writes.
- Create a checkpoint when a run stops and restore only snapshot paths, leaving
  protected and extra files untouched. Stop on file-directory type conflicts.
- Add commands for copying a summary, filing an Issue Form compatibility report,
  reviewing on Marketplace, and restoring the latest checkpoint.

NightCap 0.4.0 and earlier checkpoint histories may contain secret-like files.
Before sharing a repository, inspect the `refs/eien/checkpoint` history, rotate
any exposed credentials, then delete the local ref with
`git update-ref -d refs/eien/checkpoint`. Review reflogs, clones, backups, and
local retention before pruning unreachable objects.

## 0.4.0

- Rename the public product from Eien to NightCap while preserving the
  `ShunsukeF.eien` Marketplace ID and existing command, setting, ref, and file
  names.
- Refresh Marketplace metadata, bilingual documentation, Power Pack references,
  and the 18-second demo.
