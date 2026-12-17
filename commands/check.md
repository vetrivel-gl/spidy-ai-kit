---
description: Quality gate, review scan and test impact in one script. No model.
---

# Check

**Rules:** follow `<ai-kit>/docs/command-rules.md` → _Rules_: the nearest repo `AGENTS.md` first, else `<ai-kit>/rules/core.md` plus `ui.md` or `api.md` for this repo kind.

## Script first

This command **is** a script (`run-check.mjs`); `run-context.mjs` and `check-rules.mjs` run inside it. The model is never used except for `/check address`.

**No model.** One script runs **quality gate → review scan → test impact** on the changed files. Bare `/check` prints the command; `/check yes` runs it in the hook. `/check address` is the only path that starts the agent, and only to look at a failure.

| You type         | Script                                                          |
| ---------------- | --------------------------------------------------------------- |
| `/check`         | `node <ai-kit>/scripts/run-check.mjs` (prints the line to copy) |
| `/check yes`     | `node <ai-kit>/scripts/run-check.mjs --apply`                   |
| `/check address` | Agent looks at the last failure, previews fixes, waits for yes  |

## What the script does

| Step                                                                                                                           | Stops when                                                                                                 |
| ------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------- |
| 1. `run-quality-gate.mjs` — lint, format check, typecheck, test, build, audit                                                  | any check fails → **stop** (fix with `address`, or reply "continue anyway" and re-run with `--waive-gate`) |
| 2. code-review kit `code-review-scan.mjs` — mechanical scan of the branch diff (unconfirmed hits, score out of 100, target 85) | **Critical > 0 → stop: do not merge**                                                                      |
| 3. `run-qa-impact.mjs` — which specs use the changed shared files                                                              | —                                                                                                          |

The scan is a triage hint. The confirmed review is `/pr-code-review`; the author self-check is `/verify-code`; the attachable report is `/review-report`. The scan JSON is written to `.cursor/last-run/code-review-scan.json`. `/check yes` is the same run (kept for the "yes" wording).

Each step also runs alone: `node <ai-kit>/scripts/run-quality-gate.mjs` (gate) and `/qa impact`.

Next: `/verify-code` then `/ship`

