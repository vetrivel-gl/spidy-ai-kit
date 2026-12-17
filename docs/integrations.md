# Setup integrations (Jira / Confluence / GitHub)

One interactive script stores **tokens on your machine** (`~/.ai-kit/`, never in a repo) and records **REST vs MCP** per service. Slash commands follow that config.

```powershell
node <ai-kit>/scripts/setup-integrations.mjs --all --interactive --verify
```

Or type `/setup integrations` (bare = prints the command, `yes` = runs it).

## Interactive flow

1. **Transport** for each service: `rest` | `mcp` | `both` (`both` = REST first in commands, MCP fallback).
2. **Hosts + tokens** for Jira (default, coming soon), Confluence, GitHub (blank = keep existing).

Pressing Enter on **`both`** does not enable MCP on Server/DC; a verified **200 OK** on REST is the expected success.

## Command routing

| Service    | REST (scripts)                                        | MCP                              |
| ---------- | ----------------------------------------------------- | -------------------------------- |
| Jira       | `<ai-kit>/scripts/fetch-jira-issue.mjs`               | Atlassian Rovo                   |
| Confluence | `<ai-kit>/scripts/fetch-confluence-page.mjs`          | Atlassian Rovo                   |
| GitHub     | `<ai-kit>/scripts/run-create-pr.mjs` (`GITHUB_TOKEN`) | GitHub MCP when transport allows |

Details and the full env list: [integrations-transport.md](./integrations-transport.md).

## Gitignore helper

```powershell
node <ai-kit>/scripts/ensure-integration-gitignore.mjs --repo C:yourapp-repo
```

