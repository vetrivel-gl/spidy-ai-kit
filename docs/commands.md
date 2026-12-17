# Commands

**Testing:** [testing.md](./testing.md) · **Every slash command:** [command-rules.md](./command-rules.md) — analyze this repo first; do not invent files; do not N/A without evidence; do not recommend extra commands unless they apply. A command that **finished** ends with **one** `Next: /<command>` (chain in the rules); if it stopped or failed, it says what it needs instead. **Do not create or edit until the user approves.** If info is missing, ask and stop. No redundant code. Ask permission before `/update-context`; then follow the new context.

## Daily

`/qa <KEY> [ui|e2e|api|regression|cd|all]` → `/check` → `/verify-code` → `/ship`. Failed run: `/qa triage` → `/qa fix`. One-time: `node install.mjs` (kit) and `/setup integrations` (tokens). Details: [agents.md](./agents.md) · CD: [testing/cd-testing.md](./testing/cd-testing.md). The step commands below still work one by one.

## Test path (execute in this order)

1. `/qa <KEY>` — scope and test cases from the ticket (Jira, your project coming soon) or a paste. One question only if a wrong choice changes what the test proves. **No test code before yes.** Saves `docs/reports/<TICKET>-test-scope.md`.
2. `/generate-ui-tests` (one screen or flow; `/generate-e2e-tests` is an alias) · `/generate-api-tests` (endpoints) · `/generate-regression` (critical path). Run one only when asked. Each one previews, stops, and writes after yes.
3. `/check` (gate → review scan → impact; **stop** if the gate fails; fix after yes **or** explicit continue-despite-fail) → `/verify-code` → `/qa report` → `/ship`.

Lasting repo rule (leads): `/update-context`.

| Command                | Input                                                                  | Do                                                                                                                                  | Don’t                                                                           |
| ---------------------- | ---------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| `/update-context`      | Lasting convention                                                     | `AGENTS.md` first                                                                                                                   | Encode a ticket id                                                              |
| `/generate-ui-tests`   | One screen or flow, suite folder already in this repo                  | Propose the spec, **stop**, then write after yes                                                                                    | Install Playwright; invent a runner                                             |
| `/generate-api-tests`  | One endpoint, runner already in this repo                              | Propose the test, **stop**, then write after yes                                                                                    | Add Postman, JMeter, or a new framework                                         |
| `/generate-regression` | Critical path in the shared Playwright repo                            | Propose the spec, **stop**, then write after yes                                                                                    | Write it in a developer repo; create the Excel report                           |
| `/check`               | This repo’s `package.json` + `<ai-kit>/scripts/run-check.mjs`          | Run in **terminal**; paste output; **stop** if the gate fails; fix after yes **or** explicit waive                                  | Invent tools; judge pass/fail without running; stall on audit                   |
| `/verify-code`         | Branch diff vs the your project rules (code-review kit)                    | Mandatory / Recommended / Optional findings with `file:line`; report only                                                           | Run lint/test here; treat this command as a waive; patch files in the same turn |
| `/qa report`           | Measured test output + `token-usage-summarize.mjs` when log has counts | Named leftovers                                                                                                                     | Invent tokens / %                                                               |
| `/ship`                | Current feature branch                                                 | File table + draft commit and PR, **stop**, then commit, `pull --ff-only`, `git push`, and open the pull request (GitHub) after yes | Merge `<base>`; `--force`; push from `<base>`; unasked `.md` / kit / reports    |
| `/help`                | none / `<command>` / `flow`                                            | List commands, or one command's Purpose/Use-when/Example                                                                            | Run other commands; print more than 25 lines                                    |
| `/setup integrations`  | —                                                                      | Connect Jira / Confluence / GitHub tokens in `~/.ai-kit/`                                                                           | Store tokens in the repo                                                        |

Review commands (PR audit, re-review, report, address comments) are in the code-review kit: `/review-help`.

