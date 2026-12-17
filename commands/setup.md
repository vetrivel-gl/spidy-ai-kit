---
description: Connect Jira, Confluence and GitHub tokens on this machine. No model.
---

# Setup

## Script first

Every path is a script (`setup-integrations.mjs`, `run-doctor.mjs`). No model. Run `/doctor` first if something fails.

**No model.** The kit itself is installed once per machine with `node install.mjs` (see the kit README); `/setup` only connects your accounts.

| You type                         | What happens                                                                                                            |
| -------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `/setup`                         | prints this menu                                                                                                        |
| `/setup integrations`            | prints the command to copy: `node <ai-kit>/scripts/setup-integrations.mjs --all --interactive --verify`                 |
| `/setup integrations yes`        | the hook runs it. Jira (example-org, coming soon), Confluence and GitHub tokens go to `~/.ai-kit/`, never into the repo |
| `/setup integrations verify yes` | checks the saved tokens only (`--verify`)                                                                               |

After setup, load the tokens in the terminal: `. $HOME.ai-kitload-integrations.ps1` (PowerShell). See [<ai-kit>/docs/integrations-transport.md](<ai-kit>/docs/integrations-transport.md).

To refresh the kit: `git pull` in the kit repo, then `node install.mjs --update`.
