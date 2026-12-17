# Code review kit (shareable)

Portable **review-only** setup for **Cursor** and **Claude Code**: author self-check + PR review, shared standards, and a token-saving scan script.

Zip or copy this whole `code-review/` folder into any project, then install.

## What you get

| Path inside this kit                                      | Purpose                                                                                                                                                                                                                                                                                                |
| --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `cursor/commands/verify-code.md` (source for both tools)  | **`/verify-code`** — author pre-push check on branch changes                                                                                                                                                                                                                                           |
| `cursor/commands/pr-code-review.md`                       | **`/pr-code-review`** — reviewer PR audit + merge recommendation                                                                                                                                                                                                                                       |
| `cursor/commands/re-review.md`                            | **`/re-review`** — after fixes: checklist PASS/FAIL/N/A + remaining C/H/M/L + attachable HTML/PDF                                                                                                                                                                                                      |
| `cursor/commands/review-report.md`                        | **`/review-report`** — **final** attachable HTML/PDF (checklist + remaining C/H/M/L)                                                                                                                                                                                                                   |
| `cursor/commands/address-review.md`                       | **`/address-review`** — validate PR comments; fix only after explicit yes                                                                                                                                                                                                                              |
| `claude/agents/pr-reviewer.md`                            | Claude Code read-only reviewer agent (Read / Grep / Glob / Bash only); the review commands delegate to it                                                                                                                                                                                              |
| `copilot/code-review.instructions.md`                     | GitHub Copilot instructions; with `--tool copilot` the commands become `.github/prompts/*.prompt.md` and the skill goes to `.github/code-review/`                                                                                                                                                      |
| `ci/github-actions/ai-pr-review.yml`                      | Headless AI review on every PR (Claude Code in GitHub Actions): PR comment + PDF artifact (`--with-ci`)                                                                                                                                                                                                |
| `scripts/review-filters.mjs`                              | Grouping of repeated hits, suppressions, `--since`, `--tools`, SARIF, kit version check                                                                                                                                                                                                                |
| `scripts/tool-checks.mjs`                                 | Runs real tools (npm audit, composer audit, pip-audit, gitleaks, semgrep, eslint, tsc) → JSON for `--tools`                                                                                                                                                                                            |
| `scripts/post-review-comments.mjs`                        | Posts confirmed findings as inline PR review comments (`gh`)                                                                                                                                                                                                                                           |
| `scripts/review-trends.mjs`                               | Scores and top rules over time from `reports/review-history.jsonl`                                                                                                                                                                                                                                     |
| `scripts/build-lens-index.mjs`                            | Regenerates `references/lens-index.md` after a lens changes                                                                                                                                                                                                                                            |
| `scripts/build-plugin.mjs`                                | Experimental: Claude Code plugin package in `dist/claude-plugin/`                                                                                                                                                                                                                                      |
| `tests/`                                                  | `node --test tests/*.test.mjs` — rule samples and end-to-end scan / report / install checks                                                                                                                                                                                                            |
| `CHANGELOG.md`, `cursor/skills/code-review/VERSION`       | Kit version (shown in the scan; older installed copies get a warning)                                                                                                                                                                                                                                  |
| `scripts/write-findings.mjs`                              | Writes findings JSON into `reports/review-reports/` only (used by the read-only agent and CI)                                                                                                                                                                                                          |
| `cursor/commands/review-help.md`                          | **`/review-help`** — lists the kit commands, the typical flow, merge rules and report folders                                                                                                                                                                                                          |
| `cursor/commands/verify-functional.md`                    | **`/verify-functional`** — UI automation functional verification (helper reuse, data cleanup, hardcoded data, UI standards, shared configuration); always writes MD + PDF                                                                                                                              |
| `cursor/skills/code-review/`                              | Shared workflow + standards (one rulebook — do not duplicate)                                                                                                                                                                                                                                          |
| `cursor/skills/code-review/references/general.md`         | Every PR: correctness, cross-stack security, compatibility, tests for the change, dependencies, performance, hygiene                                                                                                                                                                                   |
| `cursor/skills/code-review/references/open-review.md`     | Every PR: open pass beyond the checklist + external research (CVE, framework pitfalls, docs) when a search tool exists                                                                                                                                                                                 |
| `cursor/skills/code-review/references/*` (surface lenses) | `ci-cd.md`, `infrastructure.md`, `database.md`, `unit-testing.md`, `selenium-java.md`, `performance-testing.md`, `contract-testing.md`, `mobile-testing.md`, `accessibility-testing.md` — loaded when the diff touches that surface                                                                    |
| `cursor/skills/code-review/overlays/`                     | Team / project rules without editing the kit (`appliesTo` / `paths` frontmatter) — see its README                                                                                                                                                                                                      |
| `scripts/stack-detect.mjs`                                | Tech stack (languages, frameworks, test tools, CI, infra), diff surfaces, suite kind (Selenium, Cypress, RestAssured, Appium, k6 …), overlays, other installed skills, new dependencies                                                                                                                |
| `scripts/extended-rules.mjs`                              | Cross-stack scan rules (injection, crypto, TLS, CI/CD, Docker, frontend safety, Selenium, unit, performance) + whole-diff checks (binaries, lockfile, cancel-in-progress vs cleanup, tests without asserts, PR size, route-map keys)                                                                   |
| `scripts/code-review-scan.mjs`                            | Mechanical scanner (JSON / `--markdown`, redacts secrets)                                                                                                                                                                                                                                              |
| `scripts/code-review-report.mjs`                          | HTML + PDF report with charts (attach to PR)                                                                                                                                                                                                                                                           |
| `scripts/code-review-redact.mjs`                          | Shared secret/URL/email redaction used by scan + report                                                                                                                                                                                                                                                |
| `scripts/code-review-score.mjs`                           | Merge hint + score (`100 − 40×C − 10×H − 3×M (max −10) − 1×L (max −5)`; DO NOT MERGE only on Critical)                                                                                                                                                                                                 |
| `scripts/functional-review-rules.mjs`                     | Functional-verification rules (`--profile functional`): helper inventory, duplicate blocks, cleanup + hardcoded-data checks                                                                                                                                                                            |
| `scripts/functional-review.mjs`                           | One-command functional scan + MD/HTML/PDF report (no LLM)                                                                                                                                                                                                                                              |
| `scripts/core-changes.mjs`                                | Core / shared change impact (every scan): config, env, auth/login, framework core, shared helpers — importers, removed / re-signed exports still in use                                                                                                                                                |
| `scripts/shared-config-gates.mjs`                         | Shared-configuration gates (`--profile functional` / `/verify-functional` only): weakened hooks / gates / CI, loosened lint / tsconfig / ignores, harness changes, copied `.env.example` account keys, other modules' `env-requirements.ts` entries, cleanup safety, shared changes inside a module PR |
| `findings.functional.example.json`                        | Findings schema for `/verify-functional` (`reviewType`, `category`, `areaStatus`)                                                                                                                                                                                                                      |
| `AGENTS.snippet.md`                                       | Optional text to paste into your project `AGENTS.md`                                                                                                                                                                                                                                                   |
| `install.mjs`                                             | Copies kit files into the target project (`--tool cursor\|claude\|both`)                                                                                                                                                                                                                               |

**Never edits product code by default** — findings and suggested fixes only.

**Merge + score:** `DO NOT MERGE` only when remaining **Critical** > 0. Remaining High → `MERGE WITH WAIVERS` (document why it is left). Score `100 − 40×C − 10×H − 3×M (max −10) − 1×L (max −5)` (target 85) always deducts, including waived High.

## Script-first (save LLM tokens)

Do **not** depend on the LLM for every repeatable step:

| Step                                                                                 | Script / command                                | LLM?                      |
| ------------------------------------------------------------------------------------ | ----------------------------------------------- | ------------------------- |
| Diff, mechanical rules, rule counts, redaction                                       | `scripts/code-review-scan.mjs --pr …`           | No                        |
| Confirm/dismiss hits, role/fixture/restore judgment                                  | `/pr-code-review` (reads scan `readFirst` only) | Yes — focused             |
| HTML/PDF with tables + **Current code** + **Suggested change** + copy-paste comments | `scripts/code-review-report.mjs`                | No — from `findings.json` |

Re-generate PDF anytime without another review chat. The findings JSON is kept; the scan takes seconds to re-run:

```bash
node scripts/code-review-scan.mjs --repo <git-root> --pr 4 --json-out reports/review-reports/pr-4/pr-4-scan.json
node scripts/code-review-report.mjs --scan reports/review-reports/pr-4/pr-4-scan.json --findings reports/review-reports/pr-4/pr-4-findings.json --out reports/review-reports/pr-4/pr-4-review --pr-url https://github.com/org/repo/pull/4
```

**One folder per review target.** Every command writes into `reports/review-reports/<tag>/`, and file names keep the `<tag>-` prefix so an attached PDF still says what it covers:

| Command                                                              | Folder                                                                                                                                        |
| :------------------------------------------------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------- |
| `/pr-code-review`, `/re-review`, `/review-report`, `/address-review` | `reports/review-reports/pr-<n>/` (a branch with no PR: `reports/review-reports/branch-<branch-slug>/`)                                        |
| `/verify-code`                                                       | `reports/review-reports/verify-<branch-slug>/`                                                                                                |
| `/verify-functional`                                                 | a PR: the same `reports/review-reports/pr-<n>/` (files `functional-pr-<n>-*`); local: `functional-local/`; vs a base: `functional-vs-<base>/` |

The scan and report scripts create `reports/review-reports/` and the target folder when they first write. **Each run also clears earlier reviews:** every other entry in `review-reports/` is removed, so the folder only holds the latest review. The current target's folder is kept, because `/re-review` and `/review-report` read the findings an earlier `/pr-code-review` left there. Nothing outside `review-reports/` is touched, and a custom `--out` elsewhere is never cleaned.

Run one review at a time. Two runs in parallel on different targets would remove each other's folder.

**Each folder stays small.** After a build, the folder keeps only:

- `<out>.pdf`
- `<out>-pr-summary.md`
- the findings JSON, which `/re-review`, `/review-report` and `/address-review` read

The report script removes the HTML after the PDF is written, plus the scan JSON and the `--diff` input when they sit in that folder. It does not write a review markdown or GitHub paste files. Pass `--keep-intermediate` to keep the HTML.

`/re-review` writes `reports/review-reports/pr-<n>/pr-<n>-rereview-findings.json` (includes `kind: "re-review"`, `checklist`, `previousFindings`) and always builds HTML/PDF. Extra sections appear only when those fields exist — first-pass `/pr-code-review` PDFs stay unchanged. Shape: `code-review/findings.rereview.example.json`.

`/review-report` is the **final** attach file: `reports/review-reports/pr-<n>/pr-<n>-final.pdf` (`kind: "final"`). Same checklist + remaining C/H/M/L sections. Prefer regenerating from the latest re-review JSON; do not overwrite the first-pass review PDF.

## Who runs what

| When                                   | Command                 | Goal                                                                              |
| -------------------------------------- | ----------------------- | --------------------------------------------------------------------------------- |
| Before push / before asking for review | `/verify-code`          | Fix **Mandatory** issues locally; save reviewer time                              |
| Close-out attach                       | `/review-report <url>`  | **Final** PDF: checklist + remaining C/H/M/L — this is the file to attach         |
| On a PR / before approve               | `/pr-code-review <url>` | Formal Critical→Low tables + merge recommendation                                 |
| After authors address comments         | `/re-review <url>`      | Checklist verified (mandatory + optional) + remaining C/H/M/L; HTML/PDF to attach |
| After review comments                  | `/address-review <pr>`  | Mark each comment VALID / NOT VALID; fix only if you say **yes**                  |

Same standards for all — no second checklist to maintain.

## Requirements

- [Cursor](https://cursor.com) (Agent / chat with project commands) and/or [Claude Code](https://claude.com/claude-code)
- Node.js 18+ (for the scan script)
- Optional: [GitHub CLI](https://cli.github.com/) `gh` authenticated (for `--pr`)

## Install into a project

From the project root (the folder that should contain `.cursor/` and/or `.claude/`):

```bash
# If this kit is already at ./code-review
node code-review/install.mjs

# Or point at the kit and/or a different project root
node path/to/code-review/install.mjs --target /path/to/your-project
```

Choose the tool (default `both`):

```bash
node code-review/install.mjs --tool claude   # .claude/ only
node code-review/install.mjs --tool cursor   # .cursor/ only
```

PowerShell (Windows):

```powershell
node .\code-review\install.mjs
# or
node .\code-review\install.mjs --target C:\path\to\your-project
```

Install copies:

- Cursor: `cursor/commands/` → `.cursor/commands/`, `cursor/skills/code-review/` → `.cursor/skills/code-review/`
- Claude Code: same files → `.claude/commands/` and `.claude/skills/code-review/` (`.cursor/` paths inside are rewritten to `.claude/` at install time, so there is still **one** rulebook to maintain under `cursor/`)
- `scripts/code-review-scan.mjs` → `scripts/code-review-scan.mjs`
- `scripts/code-review-report.mjs` → `scripts/code-review-report.mjs`
- `scripts/code-review-redact.mjs` → `scripts/code-review-redact.mjs`
- `scripts/functional-review-rules.mjs` → `scripts/functional-review-rules.mjs`
- `scripts/functional-review.mjs` → `scripts/functional-review.mjs`
- `scripts/core-changes.mjs` → `scripts/core-changes.mjs`
- `scripts/code-review-score.mjs` → `scripts/code-review-score.mjs`
- `scripts/review-folder.mjs`, `scripts/shared-config-gates.mjs`, `scripts/stack-detect.mjs`, `scripts/extended-rules.mjs` → `scripts/`

Reload Cursor (or restart Claude Code in the project) so `/pr-code-review` appears. The scan also picks up `CLAUDE.md` alongside `AGENTS.md`.

## Usage

**Developer (local branch):**

```text
/verify-code
/verify-code <git-root>
```

**Reviewer (PR):**

```text
/pr-code-review https://github.com/org/repo/pull/123
```

**Author (after review comments):**

```text
/address-review https://github.com/org/repo/pull/123
/address-review 123 mandatory
/address-review 123 critical high
```

Then reply e.g. `yes fix mandatory` or `replies only`.

**Core & shared changes (all commands):** `/pr-code-review`, `/verify-code` and `/verify-functional` all open with a **Core & shared changes — author to confirm** section. It is also in the MD and PDF reports. It lists every changed file in these areas:

| Area                   | Examples                                                   |
| :--------------------- | :--------------------------------------------------------- |
| Configuration / CI     | `playwright.config`, `tsconfig`, `package.json`, workflows |
| Environment            | `utils/env.ts`, `.env.example`                             |
| Auth / login / session | `LoginPage`, `auth/`, setup projects, MFA                  |
| Framework core         | fixtures, `BasePage`, logger, reporters, API client        |
| Shared helpers         | `utils/`, `pages/`, `locators/`, test data                 |

For each file it shows the risk, how many files import it, any exported names that were removed or re-signed but are still used, and the first changed lines. The reviewer marks each file `intended`, `unexpected` or `confirm with author`. Only real breaks become findings: a removed export that is still used is High / Mandatory, and a changed signature is Medium. The rest is a confirmation list and does not block the merge.

**Functional verification (UI automation):**

```text
/verify-functional                  # local branch changes in the default git root
/verify-functional 11               # PR #11
/verify-functional local <git-root>
```

Checks five areas from `references/ui-automation-functional.md`:

| Area                    | Checks                                                                                                                                                                                                                                                                                                                                    |
| :---------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Helper reuse            | new code reuses existing page objects / utils / API helpers (scan `helperInventory`); repeated blocks become one new helper                                                                                                                                                                                                               |
| Data cleanup            | every record created at runtime is removed, every change restored to the captured original, also when the test fails; every runtime record name contains `Automation` (prefix, suffix or middle) so leftovers can be found and deleted                                                                                                    |
| Hardcoded data          | users, companies, ids, emails, secrets, URLs from `.env` (through `utils/env.ts`); test values from `utils/test-data/`                                                                                                                                                                                                                    |
| UI automation standards | waits, asserts, locators, `.only` / `pause()`, parallel mode, timeouts, case ids                                                                                                                                                                                                                                                          |
| Shared configuration    | a module PR leaves common config alone or changes it only where §5.1 allows: no weakened hook / gate / CI step / lint / tsconfig / ignore, no `playwright.config` harness change, no copied account key in `.env.example`, only its own `env-requirements.ts` entry, cleanup safety kept; other shared changes go in their own PR to main |

In this profile the **Core & shared changes** table also lists hooks, gate scripts, env tooling, `.github/actions`, `.prettierignore`, `.editorconfig` and `.gitignore`, and moves files only one `tests/<module>/` folder uses into a "module-owned" line. `/pr-code-review` and `/verify-code` are unchanged.

It always ends by writing `<git-root>/reports/review-reports/<dir>/functional-<tag>-review.md`, `.html` and `.pdf`. It does not ask `yes pdf`. The result is **FAIL**, **PASS WITH FIXES** or **PASS**, with a status per area and a score out of 100.

No-LLM version (unconfirmed mechanical hits, same MD + PDF):

```bash
node scripts/functional-review.mjs --repo <git-root>                 # uncommitted changes
node scripts/functional-review.mjs --repo <git-root> --base main      # branch vs base
node scripts/functional-review.mjs --repo <git-root> --pr 11
```

Scan only (no LLM) — fastest mechanical gate:

```bash
# Author: committed-on-branch + uncommitted (one scan)
node scripts/code-review-scan.mjs --repo . --local --base origin/main --markdown
# Reviewer: GitHub latest PR head (not a stale local checkout)
node scripts/code-review-scan.mjs --repo <git-root> --pr 42 --markdown
```

Scan JSON `reviewIndex[].addedLineRanges` and `meta.head` are the review surface. Do not review deleted files or unchanged code. `--pr` records GitHub `headRefOid` and warns if local `HEAD` differs.

**Shareable PDF/HTML** (after `/pr-code-review`, reply `yes pdf`, or run manually):

```bash
node scripts/code-review-scan.mjs --repo <git-root> --pr 4 --json-out reports/review-reports/pr-4/pr-4-scan.json
node scripts/code-review-report.mjs --scan reports/review-reports/pr-4/pr-4-scan.json --findings reports/review-reports/pr-4/pr-4-findings.json --out reports/review-reports/pr-4/pr-4-review --title "PR #4 code review"
```

Produces `reports/review-reports/pr-4/pr-4-review.pdf` and `pr-4-review-pr-summary.md`. The PDF holds the severity tables, fix-gate rollup, charts, copy-paste comments, mechanical notes, and residual risk. The findings JSON stays beside them. The HTML used to print the PDF is deleted after the PDF is written.

## Working with the scan

| Need                       | How                                                                                                                                                                                                                        |
| :------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Accept a known exception   | Add it to `<repo>/.review/suppressions.yml` (commit it with the repo):<br>`- rule: thread-sleep`<br>`  path: src/test/java/legacy/**`<br>`  reason: legacy suite, KC-123`<br>`  owner: qa-team`<br>`  expires: 2027-03-31` |
| Re-review only new changes | `--since <previous headCommit>` (used by `/re-review` when the commit is in the local clone)                                                                                                                               |
| Add real tool results      | `node scripts/tool-checks.mjs --repo . --base origin/main --out tools.json`, then scan with `--tools tools.json`                                                                                                           |
| GitHub code scanning       | scan with `--sarif-out scan.sarif` (CI: `UPLOAD_SARIF: 'true'`)                                                                                                                                                            |
| Inline PR comments         | `node scripts/post-review-comments.mjs --pr <n> --findings <findings.json> --scan <scan.json>` (CI: `INLINE_COMMENTS: 'true'`)                                                                                             |
| Trends across repos        | `node scripts/review-trends.mjs --root C:\work --days 90`                                                                                                                                                                  |
| Big legacy diffs           | repeated hits are grouped per file; tune with `--group-per-file 4 --max-files-per-rule 25`                                                                                                                                 |

The scan score (`meta.score`) counts **unconfirmed** hits — it is a triage hint. The review score in the PDF comes from the confirmed findings. Checklist rows without a finding show **NO FINDINGS** until the reviewer confirms them in the findings JSON.

## Maintaining the kit

- Run the tests before sharing a change: `node --test tests/*.test.mjs` (needs `git`).
- After editing a lens, run `node scripts/build-lens-index.mjs` (the tests fail when the index is stale).
- New scan rule: add it to `scripts/extended-rules.mjs` with good / bad samples in `tests/extended-rules.test.mjs`.
- Bump `cursor/skills/code-review/VERSION` and add a `CHANGELOG.md` entry; re-run `install.mjs --global` (and per-repo installs).

## Global install (recommended for your own machine)

Install once; every repo you open can use the commands, and **no kit files are added to any repo** (nothing to stage or push):

```powershell
node C:\work\code-review\install.mjs --global          # Claude Code + Cursor (default)
node C:\work\code-review\install.mjs --global --tool claude
```

- Commands, the `pr-reviewer` agent and the rulebook go to your user folder (`~/.claude/…`, `~/.cursor/…`). They call the kit scripts in this folder by absolute path, so keep the kit where it is.
- **Reports go to one folder outside your repos:** `C:\work\review-reports\<repo>\pr-<n>\run-<n>\` (PDF, summary `.md`, findings and scan JSON), plus `review-history.jsonl` for trends. **Nothing is replaced:** each review (each scan) starts a new `run-<n>` folder, `latest.txt` names the newest, and a report made again in the same run is saved as `…_2`, `…_3`. `/re-review` reads the earlier findings from the previous run (`meta.previousRunDir`).

  ````
  C:\work\review-reports\kc-app-testing\pr-24\
     run-1\  pr-24-run-1-review.pdf, pr-24-run-1-review-pr-summary.md, pr-24-run-1-findings.json, pr-24-run-1-scan.json
     run-2\  pr-24-run-2-…
     latest.txt
  ``` Change it with `--reports-dir <folder>`, or keep reports inside each repo with `--reports-in-repo`. The setting lives in `~/.code-review-kit.json`; `CODE_REVIEW_REPORTS_DIR` overrides it (`repo` = in-repo).
  ````

- `reports/review-reports/` is still added to your **global git ignore** for older in-repo reports (skip with `--no-git-ignore`).
- Works in every child repo under `C:\work` and anywhere else. Open Claude Code in the repo you review (in a multi-repo folder, the reviewer `cd`s to the git root that owns the PR).
- Re-run `--global` after you update the kit. Repo overlays (`.review/overlays/`) still work.
- Per-repo install (below) is still needed for the GitHub Actions reviewer, for Copilot, and for teammates who want the kit committed with a project.

## Tools supported

| Tool                                                    | Install                                       | How you run it                                                                                                                                                                                                                                                          |
| :------------------------------------------------------ | :-------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Cursor                                                  | `--tool cursor` (or `both` / `all`)           | `/pr-code-review`, `/verify-code` … in Cursor chat                                                                                                                                                                                                                      |
| Claude Code CLI, Claude Code for VS Code / JetBrains    | `--tool claude` (or `both` / `all`)           | Same `/` commands; they delegate to the read-only **`pr-reviewer`** agent (`.claude/agents/`). You can also say "use the pr-reviewer agent to review PR 12".                                                                                                            |
| GitHub Copilot Chat (VS Code, Visual Studio, JetBrains) | `--tool copilot` (or `all`)                   | Type `/pr-code-review` … in Copilot Chat (agent mode). Prompt files live in `.github/prompts/`, the rulebook in `.github/code-review/`, instructions in `.github/instructions/code-review.instructions.md`. Copilot has no read-only lock: the prompts say review-only. |
| GitHub (every PR, any editor)                           | `--with-ci` + repo secret `ANTHROPIC_API_KEY` | `.github/workflows/ai-pr-review.yml` posts the review as a PR comment and uploads the PDF. Fork PRs are skipped (no secrets). Set `FAIL_ON_CRITICAL: 'true'` to block merges on Critical.                                                                               |

`--tool both` (default) keeps the old behaviour: Cursor + Claude Code. Copilot's prompt-file and instructions formats change between VS Code releases — if `/pr-code-review` does not show in Copilot Chat, check the current VS Code docs for prompt files.

## What the review covers

The scan classifies the repo and the diff before any rule runs:

| Scan field                             | What it holds                                                                                                                                                                                                                                         |
| :------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `meta.primaryKind`                     | `api-testing`, `ui-automation`, `e2e-regression`, `frontend-react`, `frontend`, `backend-laravel`, `backend`, `mobile-testing`, `performance-testing`, `node-service`, `library`, `infra-config`                                                      |
| `meta.techStack`                       | languages, frameworks, test tools (Playwright, Selenium, TestNG, Cypress, WebdriverIO, RestAssured, Karate, Postman, pytest, Jest, Vitest, PHPUnit, JUnit, Appium, k6, JMeter, Pact, axe …), CI, infra, package managers                              |
| `meta.surfaces`                        | what the diff touches: `ci`, `dependencies`, `docker`, `iac`, `migrations`, `unit-tests`, `performance-tests`, `contract-tests`, `a11y-tests`, `mobile-tests`, `bdd`, `routes`, `api-contract`, `auth`, `config`, `docs`, `i18n`, `app-code`, `tests` |
| `meta.applyLenses`                     | primary lens + `general.md` + surface lenses + `open-review.md` + matching overlays                                                                                                                                                                   |
| `meta.overlays`, `meta.externalSkills` | team rule files and other installed skills that fit this PR                                                                                                                                                                                           |
| `meta.newDependencies`                 | added / bumped packages, for the CVE / licence check in the open pass                                                                                                                                                                                 |

| Layer                     | Covers                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| :------------------------ | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Mechanical scan (no LLM)  | 110+ rules (line rules in `code-review-scan.mjs` + `extended-rules.mjs`, whole-diff checks, functional rules): secrets, injection (SQL / shell / path / SSRF), weak crypto, TLS off, unsafe deserialisation, CORS, JWT, XSS sinks, tokens in web storage, `target=_blank`, CI (`pull_request_target`, unpinned actions, write-all, secret echo, script injection, gates that cannot fail, cancel-in-progress beside data-changing tests), Docker, Playwright / Selenium / unit / performance smells, committed binaries, lockfile, tests without asserts, PR size / description, undefined route-map keys, core / shared change impact |
| Lenses (LLM, diff-scoped) | stack lens + general + every touched surface, with Mandatory / Recommended / Optional gates                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| Open review (LLM)         | intent vs diff, edge cases, races, contracts, plus web research when a search tool exists; findings tagged `open-review/<topic>` with a reference                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| Overlays / other skills   | team rules and installed skills, applied inside their scope                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |

## Add your own rules (overlays)

Put a markdown file with `appliesTo` (and optional `paths`) frontmatter in `<repo>/.review/overlays/` (or the kit's `cursor/skills/code-review/overlays/`). The scan lists it when it matches the PR, and the reviewer applies it like a lens. See `cursor/skills/code-review/overlays/README.md` and `_template.md`. New scan regexes go in `scripts/extended-rules.mjs`.

## Optional: AGENTS.md

Append `AGENTS.snippet.md` to your project `AGENTS.md` (Cursor) or `CLAUDE.md` (Claude Code), or create one so agents know the review workflow even without `/pr-code-review`.

## Customize

- Stack-specific rules: edit `.cursor/skills/code-review/references/stacks.md` (or `.claude/...`) after install, or `cursor/skills/code-review/references/stacks.md` in this kit before sharing.
- Project rules live outside the kit, in the user-level overlays folder (`~/.ai-kit/review-overlays/`): `<reviewOverlay>.md` for the reviewer and an optional `<reviewOverlay>.rules.mjs` with scan rules (see `scripts/review-project.mjs`). They apply only to the repos named by `repoMatch` in the AI kit's project file (`~/.ai-kit/project.json`).
- Ban patterns: edit `scripts/code-review-scan.mjs` `RULES` array.
- Functional-verification patterns: edit `FUNCTIONAL_RULES` / `FUNCTIONAL_SHARED_RULES` in `scripts/functional-review-rules.mjs` and the matching rows in `references/ui-automation-functional.md`.
- Severity: `references/severity.md` + `references/standards.md`.

## Daily helpers

| Feature                             | How                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **One-click fixes on GitHub**       | `node scripts/post-review-comments.mjs --pr <n> --findings <findings.json> --scan <scan.json>` posts inline comments. A finding whose `suggestedChange` replaces its `currentCode` lines becomes a GitHub ` ```suggestion ` — the author clicks **Commit suggestion**. `--no-suggestions` or `"suggestion": false` turns it off. The CI workflow uses the same script.                                                                                                                                                                      |
| **Learn from false positives**      | `/dismiss-finding` or `node scripts/dismiss-finding.mjs --rule <id> --path <file> --contains "<line text>" --reason "<why>"`. Reviews record the hits they proved false (`dismissedHits` in the findings JSON) automatically. Saved in `<reports folder>/<repo>/learned-suppressions.yml` (outside the repo), or with `--shared` in `.review/suppressions.yml` for the team. Every entry has a reason and expires (180 days).                                                                                                               |
| **New rules from real reviews**     | `/address-review` saves every **valid** comment (Copilot, CodeAnt, CodeRabbit, people) that no kit rule covers as a rule candidate; reviews add their own (`ruleCandidates` / `suggestedKitRules`). Saved in `<reports folder>/rule-candidates.jsonl`, the same lesson counted once with a "seen" number. `/update-rules` proposes each one as a scan rule (+ test), a lens row or an overlay row, and changes the kit **only after your yes**; rejected ones are never proposed again. `node scripts/rule-candidates.mjs list` shows them. |
| **PDF from every command**          | `/pr-code-review`, `/verify-code`, `/address-review` and `/update-rules` ask **PDF? `yes pdf`** at the end; `/re-review`, `/review-report`, `/verify-functional` always write one. `/address-review` and `/update-rules` use `scripts/activity-report.mjs` (comments handled with verdict, reply and fix / rules added and rejected). Same run folder, never replaced.                                                                                                                                                                      |
| **Pre-push check**                  | `node <kit>/install.mjs --hook <repo>` (or a folder of repos). Before every push the fast scan (no AI, no network) checks the pushed commits: Critical issues block the push, High / Medium print as warnings. `REVIEW_HOOK_STRICT=1` also blocks Mandatory Highs. Skip once: `git push --no-verify`. Remove: `--unhook <repo>`. Existing hooks are never replaced.                                                                                                                                                                         |
| **Reports always outside the repo** | With the global install, every script maps its output into `<reports folder>/<repo>/pr-<n>/run-<n>/`, also when the reviewer passes a loose name such as `pr24-review`.                                                                                                                                                                                                                                                                                                                                                                     |

## Share with others

**Zip only the `code-review/` folder** (not `reports/`, not `.env`, not `auth/`).

1. Zip `code-review/` (this README + `install.mjs` + `cursor/` + `scripts/` + `AGENTS.snippet.md` + `findings.example.json`).
2. Recipient unzips into their project as `code-review/`.
3. They run `node code-review/install.mjs` (or `--target <project-root>`).
4. Optional: paste `AGENTS.snippet.md` into their `AGENTS.md`.
5. Reload Cursor / restart Claude Code → use `/verify-code`, `/pr-code-review`, `/address-review`.

No npm install required for scan. No network required for `--local` / `--diff` scans.  
`--pr` needs `gh` auth. PDF needs Playwright or Chrome/Edge on the machine.

### Ready-to-share checklist

| Item                                                                                                                  | Status                                    |
| --------------------------------------------------------------------------------------------------------------------- | ----------------------------------------- |
| Commands: verify-code / pr-code-review / re-review / review-report / address-review / verify-functional / review-help | Included                                  |
| Skill + standards + API, UI, frontend, and backend lenses                                                             | Included                                  |
| Scan + report scripts + install                                                                                       | Included                                  |
| Findings JSON schema example                                                                                          | `findings.example.json`                   |
| Product secrets / PR reports / `.env`                                                                                 | **Do not zip** (live outside this folder) |

**Note:** Scan sets `meta.primaryKind` (`api-testing`, `ui-automation`, `e2e-regression`, `frontend-react`, `frontend`, `backend-laravel`, `backend`) plus `kindConfidence` / `askBeforeReview`. `/pr-code-review` must apply only `meta.applyLenses`, must not invent the other stack, and must **ask then review** when kind or a defect is unclear. Lenses: `api-testing.md` (HTTP tests), `ui-testing.md` (browser tests), `frontend.md` (UI app), `backend.md` (server). `meta.checklistKinds` adds the test checklist rows (`ONLY-1`, `SPEC-1`, …) when a frontend or backend diff also touches an API-test folder or a nested Playwright suite. Project-only names stay in that repo's `AGENTS.md`.
