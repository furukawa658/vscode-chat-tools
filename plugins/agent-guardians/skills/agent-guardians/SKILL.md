---
name: agent-guardians
description: Use Agent Guardians to protect AI coding-agent work from secret exposure, destructive commands, and repeated unchanged failures. Apply when reading configuration files, running shell commands, reviewing failures, or using protected repository paths.
---

# Agent Guardians Workflow

1. Use Secret Guard `secret_read_file` instead of a generic reader for files likely to contain credentials, private keys, or environment values.
2. Do not inspect, repeat, or log the value of a blocked secret-bearing path. Report only the path and the protection rule that blocked it.
3. Before shell execution, state the smallest command that verifies the intended change. Do not retry an unchanged failing command three times.
4. Treat hook denial as an enforced stop. Diagnose the local root cause, change the implementation or command, and then retry once.
5. Do not bypass a hook with an equivalent tool, shell wrapper, encoded command, or direct secret-value request.
6. Use Agent Guardians defense reports for aggregate counts only. Keep prompts, arguments, outputs, credentials, and environment values out of report files.

## Policy File

Repository owners can add `.agent-guardians.json` at the workspace root:

```json
{
  "hooks": {
    "protectedFilesEnabled": true,
    "destructiveCommandsEnabled": true,
    "repeatFailureThreshold": 3,
    "allowlist": ["config/example.env"],
    "protectedFilePatterns": ["(^|/)internal-credentials\\.json$"]
  }
}
```

Allowlist entries reduce protection. Review them with the repository security owner before adding or committing them.
