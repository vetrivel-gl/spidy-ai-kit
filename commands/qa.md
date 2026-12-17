---
description: All testing for a ticket — UI/e2e, API, regression, CD — plus triage, fix, defects and RCA. Scripts first, model only for judgement.
---

# QA

## Script first

1. `node <ai-kit>/scripts/run-context.mjs` — read the context pack (repo kind, rule files, AGENTS.md path, runner, changed files, helpers, env names, prod guard). **Do not re-read files it already summarised.** Missing prerequisite (no baseURL, env names missing, production URL) → report and **stop**; do not explore.
2. Load the rule files the pack names (not a guess) and cite rule ids (`C-`/`U-`/`A-`) in every preview. Generic repo → mark assumptions.
3. Before writing: `node <ai-kit>/scripts/check-rules.mjs --before`. After writing: `--after` must exit 0 — you may not say "done" while it fails.

## Model only for

Scope and test-case design · writing specs / page objects · deciding a failure type · wording a fix or a review point. Everything else is a script. Limits: ≤ 12 file reads, ≤ 400 diff lines, logs head/tail only, one question at a time. Details: `<ai-kit>/docs/hybrid-model.md`.

## Commands

| You type                                                                                                                                               | Runs                                                                                 | Model? |
| ------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------ | ------ |
| `/qa <KEY>` · `/qa <KEY> all`                                                                                                                          | scope + cases → testers → run → report                                               | yes    |
| `/qa <KEY> ui` (alias `e2e`) · `api`                                                                                                                   | that layer: `ui-tester` / `api-tester`                                               | yes    |
| `/qa <KEY> regression`                                                                                                                                 | `regression-writer`, one critical-path spec                                          | yes    |
| `/qa <KEY> cd`                                                                                                                                         | `ui` + `api` (+ `regression`), then the CD run                                       | yes    |
| `/qa <KEY> csv`                                                                                                                                        | scope + cases, also `docs/reports/<KEY>-test-cases.csv`                              | yes    |
| `/qa affected` · `cd` · `report` · `triage` · `rerun` · `impact` · `preflight` · `history` · `locators` · `coverage` · `defects` · `context` · `rules` | scripts run by the hook, no model (arguments: `<ai-kit>/docs/testing/qa-scripts.md`) | **no** |
| `/qa fix group <n>` · `/qa fix <test>` · pasted error                                                                                                  | `test-fixer`: type first, test-side fix, re-run                                      | yes    |
| `/qa rca <TC-ID>`                                                                                                                                      | record a product mismatch (UI), see below                                            | yes    |
| `/qa <KEY> ui from-recording` + recording                                                                                                              | `ui-tester`: recording → page objects + spec                                         | yes    |

Plain words map the same way ("only API tests for ATS-123", a pasted error → `/qa fix`, a report file → `/qa triage <file>`); confirm the mapping in one line first.

## Steps (`/qa <KEY> [layers]`)

Each step is a sub-agent with its own context; this chat keeps only the returns (≤ 10 lines).

0. **Ticket** — pasted text → save `docs/reports/<TICKET>-ticket.md`. Key only → `node <ai-kit>/scripts/fetch-jira-issue.mjs <KEY>` once (sub-agents never fetch); failure → ask for a paste.
1. **Scope** — `qa-scope` writes `docs/reports/<TICKET>-test-scope.md`. **STOP 1:** `Reply: yes · yes all · edit … · stop`. `yes all` approves scope, cases and previews; the report sign-off still waits.
2. **Preview** — one agent per needed layer, in parallel, `mode: preview`: `ui-tester` · `api-tester` · `regression-writer`. **STOP 2** (skipped after `yes all`): one table (agent · files · cases · rule ids · run command).
3. **Apply** — approved agents, `mode: apply`. Then `check-rules.mjs --after`.
4. **Run** — scripts only: `run-tests.mjs --files <new paths>`, `select-affected-tests.mjs --apply`, `run-cd-tests.mjs --apply --env <test-url>` (never production). Print Result, Exit, failing names. Fail → `Reply: retry · address · skip · stop` (≤ 2 fix attempts, tests only).
5. **Report** — `run-qa-report.mjs --ticket <KEY>`. **STOP 3:** `Reply: /qa report yes · edit … · stop`.

## Fix (`/qa fix`)

Loop: `/qa preflight` → `/qa triage` → `/qa rerun group 1 yes` → `/qa fix group 1` → `/qa triage`. Input: a group from the last triage, a test, or a pasted error (summarise with triage, never paste a whole report). `test-fixer` decides the type, runs `/qa impact`, writes `docs/reports/qa-fix-<group|test>-preview.md`. Flaky, environment or product-bug types change nothing. **STOP:** `Reply: yes · edit … · skip · stop`; apply edits only the preview's rows and re-runs with `--retries=0`.

## Defects (API repos) — `/qa defects`

Read-only script: lists `known-defects.ts` entries now passing (verify the fix, then remove the entry), stale ones (no matching TC / ticket) and active ones (`rules/api.md` A-3.5, A-9.4). Not an API repo → says so and stops.

## RCA (UI repos) — `/qa rca <TC-ID>`

Stage differs from the sheet and the test must fail: run `/qa context`, then record it through the repo's own RCA helper (`recordSettingsProductRca({ testCaseId, expected, actual, defectTag?, notes? })`, output in `stlc-evidence/`) **and** keep the `throw new Error('[Product] <TC-ID>: … RCA recorded.')` — never `test.skip`, never green (`U-` rules, `C-5.2`). Preview → yes → write; `check-rules.mjs --after` must pass. No such helper in the repo → report, do not invent one.

## Rules

- Only runners already in the repo; a missing one is N/A with evidence. Testers never edit product code; a failing test stays failing.
- Pass/fail, selection and the report come from scripts. Env values are never printed. Never production.
- Every stop ends with one `Reply:` line. Triage/fix end with 2–4 numbered next choices, recommended first.
- Rules 0.A–0.H: `<ai-kit>/docs/command-rules.md` (open only if unclear). Tokens: the hooks log them; no token table.

