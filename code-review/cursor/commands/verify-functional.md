---
description: Functional verification of UI automation changes — helper reuse, data cleanup, hardcoded data, UI standards, shared configuration — always writes MD + PDF report (review only)
---

**Review only.** Do not edit, format or commit product code. Writing the scan, findings and report files under `<git-root>/reports/` is allowed.

Check the **changed** UI automation code against the five areas in `.cursor/skills/code-review/references/ui-automation-functional.md`:

1. **Helper reuse** — existing page objects / utils / API helpers reused; repeated code extracted into a new helper
2. **Data cleanup** — every record created at runtime removed, every change restored to the captured original, also on failure; every runtime record name contains `Automation` (prefix, suffix or middle) for residual cleanup
3. **Hardcoded data** — users, companies, ids, emails, secrets, URLs from `.env` (through `utils/env.ts`); test values from `utils/test-data/`
4. **UI automation standards** — waits, asserts, locators, sessions, run settings
5. **Shared configuration** — module changes leave common config, gates, harness and the `.env` pool alone, or change them only where §5.1 of the rulebook allows (own PR to main otherwise)

## Target

From the user message after this command:

| Input             | Mode                                   | Scan flag                                  | Report tag    | Folder `<dir>`                                                                   |
| :---------------- | :------------------------------------- | :----------------------------------------- | :------------ | :------------------------------------------------------------------------------- |
| nothing / `local` | uncommitted + committed branch changes | `--local --base <default-base>` (one scan) | `local`       | `functional-local`                                                               |
| PR number or URL  | PR diff                                | `--pr <n>`                                 | `pr-<n>`      | `pr-<n>` (shared with `/pr-code-review` of that PR, so neither clears the other) |
| `base <branch>`   | branch vs that base                    | `--base <branch>`                          | `vs-<branch>` | `functional-vs-<branch>`                                                         |

File names always start `functional-<tag>-`, e.g. `reports/review-reports/pr-6/functional-pr-6-review.pdf` next to `pr-6-review.pdf`.

Git root defaults to the Playwright package; default base is the repo default branch (`main` / `master`, or the name in `AGENTS.md`).

## Workflow

1. Run the functional scan (read-only) and keep the JSON:
   ```bash
   node scripts/code-review-scan.mjs --repo <git-root> --pr <n> --profile functional --json-out <git-root>/reports/review-reports/<dir>/functional-<tag>-scan.json
   # local: --local --base <default-base> in one scan (committed-on-branch + uncommitted + untracked)
   ```
2. Read `references/ui-automation-functional.md` (rule ids, defaults, verdict), [SKILL.md](../skills/code-review/SKILL.md) diff-scope rules, and the nearest `AGENTS.md`. If the repo has a helper catalogue (often `utils/api/README.md`), read that too.
3. Review **`reviewIndex` / `readFirst` only** (added and changed lines). For each area:
   - **Helpers:** compare new functions and repeated blocks against `helperInventory` in the scan JSON and the helper catalogues. Open the existing helper before saying "reuse it". Where code repeats or an inline flow should be shared, propose the **new helper** (name, signature, file).
   - **Cleanup:** list every entity the changed tests create or change, and confirm where it is removed or restored (`cleanup.add`, `finally`, `afterEach`). Read the whole test, not only the hunk, before reporting a missing cleanup. For every created record, follow its name to the generator or test-data export and confirm it contains `Automation`. If it does not, the finding is `test-data-name-no-automation-tag` or `created-data-no-automation-tag`, and the **Suggested change** shows the tagged name.
   - **Hardcoded data:** for every literal user, company, id, email, phone, country, URL, date or input value, name the exact `.env` key or test-data export it should come from. Users, companies and accounts must be `.env`; test values must be test-data files.
   - **Standards:** confirm or dismiss the standards hits, then check the _(review)_ rules (assert after action, persisted value, test independence, role fixture, Blocked-not-Pass).
   - **Shared configuration:** confirm or dismiss every `shared-config` hit against the §5.1 table. Then judge **each** row of `coreChanges.files` (not `coreChanges.moduleOwned`): which §5.1 case it is, allowed or not. A weakened gate, a copied account key in `.env.example`, or another module's `env-requirements.ts` entry stays High · Mandatory unless the author shows the team agreed it (then waive with reason + owner). A shared change that is allowed but belongs in its own PR is `shared-change-in-module-pr` (Medium).
4. Confirm or dismiss **every** scan hit. A dismissed hit goes in §9 with the reason (placeholder text, login spec, page-specific method name …). Do not report what you could not confirm; put it under residual risk.
5. Produce the output below, then **always** write the findings JSON and build the report (no confirmation needed).

## Output (chat)

Left-aligned tables (`|:---|`). Each finding: severity, fix gate, area, `path:line`, rule id, problem, recommendation, confidence; review comments carry **Current code** + **Suggested change** fences (redacted).

1. **Summary** — target, mode, reviewable / deleted counts, **Result: FAIL | PASS WITH FIXES | PASS**, merge recommendation, **Score: N / 100**
2. **Verification areas** — one row per area: status (`fail` / `pass with fixes` / `pass` / `n/a`), Critical/High/Medium/Low counts, one-line note
   **Core & shared changes** — from scan `coreChanges`, as in SKILL.md §1a: each changed framework-core / config / env / auth / tooling / shared-helper file, what changed, who is affected, the §5.1 case it falls under (allowed / not allowed), `intended` / `unexpected` / `confirm with author` (also write `coreChangeReview` into findings JSON). List `coreChanges.moduleOwned` in one line under the table (module-owned, no confirmation needed).
3. **Critical · High · Medium · Low** — four separate tables (`**High: 0 — no high findings.**` when empty), with an Area column
4. **Helper suggestions** — reuse: `new code → existing helper (file)`; create: `proposed helper (signature, file) → call sites it replaces`
5. **Cleanup map** — entity created/changed · where · name has `Automation`? · cleanup present? · where queued
6. **Hardcoded-data map** — literal (redacted) · kind · where it should come from (`.env` key / test-data export)
7. **Review comments (copy-paste)** — grouped Mandatory / Recommended / Optional (format: `references/comment-template.md`)
8. **Fix-gate rollup**
9. **Scan notes** — hits per area, confirmed vs dismissed (with reasons)
10. **Residual risk** + report paths

## Report (always)

1. Write `<git-root>/reports/review-reports/<dir>/functional-<tag>-findings.json` (schema: `findings.functional.example.json` in the kit). Set `"reviewType": "functional"`, a `category` on every finding (`helpers` / `cleanup` / `hardcoded-data` / `standards` / `shared-config`), an `areaStatus` row per area (`area`, `status`, `note`), `mergeRecommendation` (kit rule: Critical → `DO NOT MERGE`, High → `MERGE WITH WAIVERS` + `waiver` on each High left, else `OK TO MERGE`), `verdict` (the Result), `summary` starting `Score: N/100. ` (100 − 40×C − 10×H − 3×M (max −10) − 1×L (max −5)), `scanNotes`, `residualRisk`. Put the helper suggestions, cleanup map and hardcoded-data map into findings (`suggestedChange`) or `residualRisk` so they reach the PDF.
2. Build MD + HTML + PDF:
   ```bash
   node scripts/code-review-report.mjs --scan <git-root>/reports/review-reports/<dir>/functional-<tag>-scan.json --findings <git-root>/reports/review-reports/<dir>/functional-<tag>-findings.json --out <git-root>/reports/review-reports/<dir>/functional-<tag>-review --title "Functional verification — <target>" [--pr-url <url>]
   ```
3. Return the `.md` and `.pdf` paths (the script removes the scan JSON and HTML once the PDF exists). If the PDF step is skipped (no Playwright / Chrome), say so and give the HTML path, which is kept in that case.

No-LLM shortcut (mechanical hits only, unconfirmed): `node scripts/functional-review.mjs --repo <git-root> [--pr <n> | --base <branch>]`.

$ARGUMENTS
