---
description: Review-only PR/diff audit — Critical/High/Medium/Low findings with file:line, fix guidance, and GitHub-ready comments (never edits code)
---

**Claude Code:** when `.claude/agents/pr-reviewer.md` exists, hand this command to the **`pr-reviewer`** agent (pass the command name, the target, and `pdf` if the user asked for a report) and relay its output; it has no file-editing tools. If you _are_ the `pr-reviewer` agent, ignore this line and follow the steps below. Cursor and Copilot follow the steps below directly.

**Review only.** Do not edit, create, delete, format, or commit any files. Do not apply fixes. Output findings and suggested changes as review comments only.

Review the target with a full code-review mindset. Prioritize bugs, behavioral regressions, security issues, weak/tautology tests, DRY/duplication, complexity, missing verification, and repo/stack standards.

## Target

Use the PR URL, PR number, branch, or local diff from the user message after this command. If none is given, review the current branch against its default base (`main`/`master`).

If the workspace is a multi-package root, run the review from the git root that owns the PR (pass that path as `--repo` to the scan).

## Mandatory workflow

1. Read and follow `.cursor/skills/code-review/SKILL.md` and `references/standards.md`. **Do not** load UI Playwright docs until the scan classifies the repo.
2. Run the token-saving scan first (do not skip) — read-only. **`--pr` is required for PR review** so the diff is GitHub’s latest head (not a stale local checkout):
   ```bash
   node scripts/code-review-scan.mjs --repo <git-root> --pr <url-or-number>
   ```
   Record `meta.head` and **`meta.primaryKind`**. If `meta.headMatchesLocal` is false, do **not** Read on-disk files — use scan JSON + `gh pr diff` only.
   For unpushed author work only: `node scripts/code-review-scan.mjs --repo <git-root> --local --base origin/main` (or the repo's default branch).
3. **Classify before reviewing:** state `primaryKind` and `kindConfidence`. Read **only** `meta.applyLenses`. API testing → `api-testing.md` (no locators/POM). UI e2e → `ui-testing.md`. Frontend → `frontend.md`. Backend → `backend.md`. If the project overlay (`meta.projectOverlay`) is listed in `meta.overlays`, read only its section for this `primaryKind`. Never invent findings from `meta.skipLenses`. Checklist rows whose `kinds` omit this `primaryKind` and `meta.checklistKinds` are N/A. When the diff includes Playwright specs or API tests, mark these rows on those files only: page objects hold locators and specs hold `expect`; no fixed sleep, `.only`, or skip that hides a failure; a created record is unique (and follows the project overlay's naming rule, if it has one) and is cleaned up; a screen spec is not a full journey and a regression spec is not a single-screen check; secrets stay in env. Skip those rows when the diff has none of those files.
4. **If in doubt, ask first.** If `meta.askBeforeReview`, kind is unclear, the git root/PR is missing, or a defect is not proven on the diff: ask 1–5 questions and **wait**. Do not emit finding tables until clarified. Critical/High require high confidence and a quoted snippet; otherwise omit or ask.
5. Use the scan JSON as the mechanical baseline. Review **`reviewIndex` + `addedLineRanges` / `readFirst` only**. Treat `deletedIndex` as removals. Drop any finding whose line is outside `addedLineRanges`. **Do not** review deleted or pre-existing unchanged code. Confirm scan hits; dismiss false positives. One finding per root cause — no redundant checklist dumps.
6. Apply nearest package `AGENTS.md` and engineering judgment **inside the classified stack**. Do not invent frontend behaviour on an API PR.
   - Always walk `references/general.md` (correctness, cross-stack security, compatibility, tests for the change, dependencies, performance, hygiene) and every **surface lens** in `meta.applyLenses` (`ci-cd.md`, `infrastructure.md`, `database.md`, `unit-testing.md`, `selenium-java.md`, `performance-testing.md`, `contract-testing.md`, `mobile-testing.md`, `accessibility-testing.md`) on the files of that surface.
   - Read every overlay in `meta.overlays` and apply it inside its scope. Load a skill from `meta.externalSkills` only when its description fits this PR.
   - **Open review (mandatory):** run `references/open-review.md` after the checklist — intent vs diff, the open pass on each changed hunk, and, when a web-search / docs tool is available, research `meta.newDependencies` (CVE / licence / deprecation), framework-version pitfalls for `meta.techStack`, and APIs used for the first time. Report as `open-review/<topic>` (`source: "open-review"`, `reference: <url>`). Add **Suggested kit rule** lines for patterns that will recur.
7. Produce the skill output format (include **Kind**, **Stack** = `meta.techStack.summary`, **Surfaces**, lenses / overlays applied and the one-line **intent check** in the summary):
   - **Core & shared changes (§1a)** right after the summary: every changed framework-core, config / CI, env, auth / login and shared-helper file from scan `coreChanges`, with what changed, who is affected, and `intended` / `unexpected` / `confirm with author` — so the author confirms the change is intended and existing behaviour is unchanged
   - Separate tables for **Critical**, **High**, **Medium**, **Low** (if a severity has 0 findings, say e.g. **Critical: 0 — no critical findings.**)
   - **Left-align** all prose columns (`|:---|` in markdown)
   - Tag each finding **Mandatory** / **Recommended** / **Optional**
   - Every finding cites **`path:line`** in the severity table. Chat stops after Summary, Critical, High, Medium, Low, and the fix-gate rollup. Do **not** paste review comments or code fences in chat. Store **Current code** + **Suggested change** in the findings JSON for the PDF (see `references/comment-template.md`). Do not change the PDF/HTML/markdown report layout.
   - Prefer `--pr <url>` so the review matches GitHub, not a divergent local branch
   - Explicit **merge recommendation** (DO NOT MERGE only if Critical remains; High → MERGE WITH WAIVERS; else OK TO MERGE)
   - Report kit **score** (`100 − 40×C − 10×H − 3×M (max −10) − 1×L (max −5)`, target 85)
   - Never approve or recommend push to main while **Critical** findings remain. High may be left with a documented reason.
   - Never modify the codebase
   - **CI on the head:** `meta.ciChecks` (from GitHub). Failing checks go in the summary; a failure caused by the changed code is a finding. Do not approve while checks are failing or still running.
   - **Gates:** list the repo's own gates (install, lint / typecheck, unit tests, spec listing) as Pass / Fail / Not run, with the reason for Not run; put the not-run ones in `checksNotRun`.
   - **Comments already on the PR** from bots / tools: `VALID` | `STALE` | `WRONG` | `FALSE_POSITIVE` with evidence; do not repeat a valid one as a new finding without saying it was already raised.
   - **Decisions for the product owner:** list questions only the product can answer (accepted risks, intended removals) separately from findings.
8. After the review, ask: **Create a PDF/HTML report to attach to the PR? Reply: `yes pdf`.** Only if the user confirms, run `scripts/code-review-report.mjs` with scan + findings JSON and return the file paths.

After authors address comments, use **`/re-review`** for the attachable checklist + remaining C/H/M/L report. Do not change this first-pass PDF layout.

$ARGUMENTS
