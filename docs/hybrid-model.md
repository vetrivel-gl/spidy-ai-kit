# Hybrid model: scripts first, the model only where judgement is needed

Every deterministic step is a script, so tokens go to the parts that need thinking. Each command starts with `node <ai-kit>/scripts/run-context.mjs` and reads its compact output instead of exploring the repo.

| Step                                                                                                                          | Done by                           | Script                                                                       |
| ----------------------------------------------------------------------------------------------------------------------------- | --------------------------------- | ---------------------------------------------------------------------------- |
| Repo kind (UI / API / generic), git root, branch, base, changed files                                                         | script                            | `run-context.mjs`                                                            |
| Which rule files apply, nearest `AGENTS.md`, runner and config paths, existing helpers / page objects, env variable **names** | script                            | `run-context.mjs`                                                            |
| Banned patterns before and after the model writes (`waitForTimeout`, `expect` in pages, tautologies, secret fallbacks, …)     | script                            | `check-rules.mjs`                                                            |
| Repo `AGENTS.md` vs the global rules (pointer, duplicates, contradictions)                                                    | script                            | `check-rule-drift.mjs`                                                       |
| Machine and repo readiness (Node, install version, `gh` login, env names)                                                     | script                            | `run-doctor.mjs`                                                             |
| Lint, format, typecheck, repo gates, test impact, review scan                                                                 | script                            | `run-check.mjs`                                                              |
| Triage, rerun, history, locators, coverage, preflight, known defects, report                                                  | script                            | `run-qa-*.mjs`                                                               |
| Commit, push, PR, PR comments                                                                                                 | script                            | `run-commit.mjs`, `run-push.mjs`, `run-create-pr.mjs`, `run-pr-comments.mjs` |
| Scope and test-case design from a ticket                                                                                      | **model**                         | —                                                                            |
| Writing specs, page objects, schemas, payloads                                                                                | **model**                         | —                                                                            |
| Deciding why a test failed and wording the test-side fix                                                                      | **model**                         | —                                                                            |
| Review findings and review comments                                                                                           | **model** (after the review scan) | `code-review-scan.mjs` first                                                 |

## Model limits

≤ 12 file reads per step · ≤ 400 diff lines sent · logs as head/tail with counts · one question at a time · a sub-agent returns ≤ 10 lines · ≤ 2 fix attempts after a failure.

## Guardrails

- **Preview → yes → write.** No write without an explicit yes. The rule scan runs after the write and must pass before the step is called done.
- **No production.** `/qa cd`, `/qa rerun` and `/qa preflight` refuse a URL that looks like production.
- **No secret values.** Scripts print env names only; error output is masked.
- **Stop early.** A missing prerequisite (no base URL, missing env names, a production host) is reported and the step stops; the model does not go exploring.
- **Cache.** The context pack is cached per git HEAD and working-tree hash under `~/.ai-kit/cache`, so repeating a command does not re-detect the repo.
- **Generic repos.** Outside the test automation UI/API layouts the kit falls back to the core rules plus the repo's own conventions, and marks each assumption.

