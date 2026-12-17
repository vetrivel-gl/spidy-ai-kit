# Integration transport (REST vs MCP)

## Run from any repo (after `node install.mjs`)

```powershell
cd C:\path\to\your-app-repo
node <ai-kit>/scripts/setup-integrations.mjs --all --interactive --verify
node <ai-kit>/scripts/setup-integrations.mjs --verify
```

Slash command: **`/setup integrations`** (see `<ai-kit>/commands/setup.md`).

Credentials always go to **`~/.ai-kit/`** on your machine, not into git.

## What gets written

| File                                 | Purpose                                                               |
| ------------------------------------ | --------------------------------------------------------------------- |
| `~/.ai-kit/integrations.env`         | tokens + `JIRA_TRANSPORT`, `CONFLUENCE_TRANSPORT`, `GITHUB_TRANSPORT` |
| `~/.ai-kit/integrations.config.json` | Same transport choices (no secrets)                                   |
| `~/.cursor/mcp.json`                 | Atlassian / GitHub MCP **only** when transport is `mcp` or `both`     |

Load env in each terminal (or restart Cursor after MCP changes):

```powershell
. $HOME\.ai-kit\load-integrations.ps1
```

## Transport values

| Value  | Meaning                                                                |
| ------ | ---------------------------------------------------------------------- |
| `rest` | Run kit **terminal scripts** only (lower LLM tokens)                   |
| `mcp`  | Use **Cursor MCP** tools only                                          |
| `both` | **REST first**; if the script fails or returns nothing useful, use MCP |

GitHub is the pull request host. `/ship` calls `run-create-pr.mjs` with `GITHUB_TOKEN`. Jira (your project, coming soon) and Confluence use REST scripts; Cloud can use MCP when enabled.

## REST scripts

After `load-integrations.ps1`:

| Need                | Command                                                           |
| ------------------- | ----------------------------------------------------------------- |
| Jira issue          | `node <ai-kit>/scripts/fetch-jira-issue.mjs KEY [--comments]`     |
| Confluence page     | `node <ai-kit>/scripts/fetch-confluence-page.mjs <url or pageId>` |
| GitHub pull request | `node <ai-kit>/scripts/run-create-pr.mjs` (`GITHUB_TOKEN`)        |
| GitHub PR comments  | `/ship comments` (`node <ai-kit>/scripts/run-pr-comments.mjs`)    |

Read `JIRA_TRANSPORT` / `CONFLUENCE_TRANSPORT` from the loaded env before choosing MCP vs REST.

## Slash commands

| Command     | Jira / Confluence                                  | GitHub         |
| ----------- | -------------------------------------------------- | -------------- |
| `/qa <KEY>` | REST or MCP per transport; paste still skips fetch | Not used       |
| `/ship`     | —                                                  | `GITHUB_TOKEN` |

Do not commit tokens or `mcp.json` into the product repo.

