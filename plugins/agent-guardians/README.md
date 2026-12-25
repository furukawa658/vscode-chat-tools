# Agent Guardians Copilot Plugin

This plugin adds Agent Guardians enforcement hooks to GitHub Copilot sessions.

## What It Blocks

- Reads of likely secret-bearing files through generic agent tools
- Destructive commands such as recursive force deletion and hard Git resets
- Unchanged commands that fail repeatedly

The plugin records aggregate counts and command fingerprints. It does not save prompts, tool arguments, file contents, credentials, or complete command lines.

## Requirements

- GitHub Copilot with agent hook support
- Node.js available on the execution host
- A trusted workspace for repository policy files

## Install

Register this repository as a plugin marketplace, install `agent-guardians@vscode-chat-tools`, and start a fresh Copilot session.

For the five-Guard VS Code extension with Secret, Code, Context, Reasoning, and Decision tools, install `ShunsukeF.shintoghi` from the Visual Studio Marketplace.

## Policy

Copy the `hooks` object from the included skill into `.agent-guardians.json` when a repository needs exceptions or a different repeat-failure threshold.

Hooks are an additional control. They are not a replacement for sandboxing, permissions, repository access controls, secret managers, or human review.
