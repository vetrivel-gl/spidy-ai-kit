---
description: Pre-push self-check on local branch changes vs standards — Mandatory/Recommended/Optional (saves time before /pr-code-review)
---

**Claude Code:** when `.claude/agents/pr-reviewer.md` exists, hand this command to the **`pr-reviewer`** agent (pass the command name, the target, and `pdf` if the user asked for a report) and relay its output; it has no file-editing tools. If you _are_ the `pr-reviewer` agent, ignore this line and follow the steps below. Cursor and Copilot follow the steps below directly.

**Author pre-push mode.** Cross-check **changed files on this branch** (not the whole repo) against project standards so the developer can fix issues **before** push or asking for review.

Do **not** edit, commit, or “auto-fix” code unless the user explicitly asks you to apply fixes. Default: report only.

## Target

Use the git root from the user message. If none, use the cwd git root or ask once.

Compare against the repo default branch **including uncommitted changes** in **one** scan (committed-on-branch + dirty + untracked).

Use the repo's default branch: `origin/main` (or `origin/master`), unless the project overlay names another base branch (for example `origin/develop`).

```bash
node scripts/code-review-scan.mjs --repo <git-root> --local --base origin/main --markdown
# Project overlay names another base branch:
node scripts/code-review-scan.mjs --repo <git-root> --local --base origin/<base-branch> --markdown
```

Do **not** run two separate scans and mix their file lists.

Review **`reviewIndex` + `addedLineRanges` only** (new/changed lines). Ignore deleted files and unchanged file body. Do not open whole files. Redact secrets in evidence.

## Standards (reuse — do not invent a second rulebook)

1. Run the scan first and **classify** from `meta.primaryKind` (same as `/pr-code-review`).
2. `.cursor/skills/code-review/SKILL.md` (diff scope, severity tables, fix gates)
3. `references/standards.md`
4. Then **only** `meta.applyLenses`: `api-testing.md` for **api-testing**; `ui-testing.md` + `playwright-typescript.md` for **UI e2e**; `frontend.md` for a UI app; `backend.md` for a server. If the project overlay (`meta.projectOverlay`) is listed in `meta.overlays`, read only its section for this `primaryKind`. Never load another stack's docs. Mark checklist rows N/A when their `kinds` omit this `primaryKind` and `meta.checklistKinds`.
5. `references/general.md` on every change, plus each surface lens listed in `meta.applyLenses` (CI, infra, database, unit, Selenium, performance, contract, mobile, accessibility) on the files of that surface, and every overlay in `meta.overlays`
6. Nearest package `AGENTS.md`
7. The open pass in `references/open-review.md` (research new dependencies and framework pitfalls when a search tool is available)

Standards apply only to that changed surface — not the rest of the repo. Confirm scan hits; dismiss false positives; one finding per root cause. Do not review deleted or unchanged pre-existing code.

## Output (developer-focused)

### 1. Push readiness

One line: **READY TO PUSH** | **FIX BEFORE PUSH** | **FIX THEN OPTIONAL POLISH**

- Any **Critical** → `FIX BEFORE PUSH`
- Remaining **High** (no Critical) → `PUSH WITH WAIVERS` (document why High is left; score still deducts)
- Only Recommended/Optional → `FIX THEN OPTIONAL POLISH` (can push)
- None → `READY TO PUSH` (still suggest `/pr-code-review` on the PR)
- Always print kit **score** (`100 − 40×C − 10×H − 3×M (max −10) − 1×L (max −5)`, target 85)

### 1a. Core & shared changes — confirm they are intended

From scan `coreChanges`: every changed file in framework core, configuration / CI, env, auth / login / session and shared helpers. Use the table and rules in SKILL.md §1a. Write it to the author: "you changed X; it affects Y (N importers); confirm this is intended." Anything that breaks existing callers (`removed-export-still-used`, `core-signature-changed`) is also a finding below. If none: **Core & shared changes: none.**

### 2. Separate tables

Same as `/pr-code-review`: Critical / High / Medium / Low. If zero: **Critical: 0 — no critical findings.**

Columns: Fix gate | Location | Rule | Problem | Recommendation | Confidence

For each finding (especially Mandatory), under a short list or in comments show:

- **Location** `path:line`
- **Current code** (fenced, redacted)
- **Suggested change** (fenced replacement the author can apply)

### 3. Fix-gate rollup

| Mandatory | Must fix before push / review request |
| Recommended | Should fix; ask reviewer only if waived |
| Optional | Nice-to-have |

### 4. Next steps for the author

Short checklist: what to fix first (Mandatory), then re-run `/verify-code`, then open PR and use `/pr-code-review` for the formal review.

Do **not** produce a long GitHub approval verdict unless asked — this is a self-check, not merge approval.

Use **left-aligned** markdown tables (`|:---|`). After the check, ask: **Create PDF/HTML report? Reply: `yes pdf`.** Generate only if the user confirms (via `scripts/code-review-report.mjs`). Keep the scan, findings and report in `<git-root>/reports/review-reports/verify-<branch-slug>/` (e.g. `reports/review-reports/verify-kct_userAccess/verify-kct_userAccess-review.pdf`; `<branch-slug>` = branch name with `/` and other non-word characters turned into `-`).

$ARGUMENTS
