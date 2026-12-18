---
description: Re-review after fixes — verify previous blockers, mark every mandatory/optional checklist item, remaining Critical/High/Medium/Low, and attach HTML/PDF
---

**Claude Code:** when `.claude/agents/pr-reviewer.md` exists, hand this command to the **`pr-reviewer`** agent (pass the command name, the target, and `pdf` if the user asked for a report) and relay its output; it has no file-editing tools. If you _are_ the `pr-reviewer` agent, ignore this line and follow the steps below. Cursor and Copilot follow the steps below directly.

**Re-review only.** Do not edit product code. Do not change the `/pr-code-review` first-pass report format.

Use after authors addressed a prior `/pr-code-review`. Produce an **attachable** report that answers:

1. What checklist items we verified (Mandatory and Optional) — PASS / FAIL / N/A
2. Whether **Critical / High / Medium / Low** issues are **still present**
3. Status of **previous** Mandatory/High findings (Fully fixed / Partial / Still open / Not valid)

## Target

PR URL/number from the user message. Prefer `--pr` so the head matches GitHub.

Previous findings (first match wins):

- Path the user gives (`reports/review-reports/pr-N/pr-N-findings.json`). After a global install each review is its own run folder (`meta.reportsDir/pr-N/run-<n>/`): the new scan starts the next run, and the earlier findings are in **`meta.previousRunDir`** (`pr-N-run-<n>-findings.json`, or the newest `-rereview-findings.json` there). Keep passing `reports/review-reports/pr-N/pr-N-…` to the scripts — they map it into the current run
- `reports/review-reports/pr-<n>/pr-<n>-findings.json` under the workspace or package (older runs: flat `reports/pr-<n>-findings.json` or `reports/pr-<n>/pr-<n>-findings.json`)
- Last `/pr-code-review` findings JSON they name in chat

If none exists, still run the checklist + remaining-severity tables; say previous-blocker verification was skipped.

## Mandatory workflow

1. Read `.cursor/skills/code-review/SKILL.md`. **Do not** load UI Playwright docs until the scan classifies the repo. Redact secrets.
2. Scan (read-only) against **GitHub’s current PR head** (do not use a stale local branch or an old scan JSON as the live diff):
   ```bash
   node scripts/code-review-scan.mjs --repo <git-root> --pr <url-or-number> --json-out reports/review-reports/pr-<n>/pr-<n>-rereview-scan.json
   # incremental (only lines changed since the last reviewed commit; previous findings JSON `headCommit`):
   node scripts/code-review-scan.mjs --repo <git-root> --pr <url-or-number> --since <previous-headCommit> --json-out reports/review-reports/pr-<n>/pr-<n>-rereview-scan.json
   ```
   Use `--since` when the previous findings JSON has a `headCommit` that is in the local clone; verify the previous findings on the current head either way.
   Set findings `headCommit` to `meta.head`. Record **`meta.primaryKind`**. If `meta.headMatchesLocal` is false, do not Read on-disk files.
   **Classify:** apply **only** `meta.applyLenses`. API testing → `api-testing.md`. UI e2e → `ui-testing.md`. Frontend → `frontend.md` (FE-1–FE-10). Backend → `backend.md` (BE-1–BE-9). If the project overlay (`meta.projectOverlay`) is listed in `meta.overlays`, read only its section for this `primaryKind`. Mark a checklist row **N/A** when its `kinds` include neither `primaryKind` nor any of `meta.checklistKinds` (UI/POM/Ant Design rows on an API, frontend, or backend PR, and the reverse). Confirm scan hits; dismiss false positives; one finding per root cause.
3. Review **current** added/modified lines only (`reviewIndex` + `addedLineRanges` / `readFirst`). Do not treat `deletedIndex` as live code. Do not open whole files or flag pre-existing lines. Previous findings marked `FULLY_FIXED` only if that added-line issue is gone on **this** head. A previous finding that was a **false positive** (wrong stack, dummy SECRET, deleted file) → `NOT_VALID`.
4. For **each previous finding**, mark: `FULLY_FIXED` | `PARTIAL` | `STILL_OPEN` | `NOT_VALID` | `UNPROVEN` with one-line evidence (file:line, no secrets). `NOT_VALID` includes a claim about code that does not exist at the SHA it cites (say so: the record needs correcting). `UNPROVEN` = not checked in enough detail to say; never report it as fixed.
   - **Earlier review documents** (a reviewer's own write-up, not only the kit's findings JSON): verify each claim the same way and add a one-line verdict on the document (Accurate / Needs correction) so a wrong record is not kept.
   - **Bot and tool comments still on the PR** (Copilot, CodeAnt, CodeRabbit, CodeQL, Sonar, Snyk): one row each — `VALID` | `FIXED` | `STALE` (the file or line no longer exists at head) | `WRONG` (the code says otherwise) | `FALSE_POSITIVE` (with the reason to dismiss it) — with evidence. Valid ones the kit missed become rule candidates (see `/address-review`).
   - **Gates** (when the repo has them and running them is read-only): install (`npm ci --ignore-scripts`), lint / format / typecheck, unit tests, "every spec loads" (`playwright test --list`). Record each as Pass / Fail / Not run (with the reason). Never mark a gate Pass that was not run.
   - If the user (this thread or PR comment) says the change is **intentional / expected / by design**, treat it as a **waiver**, not a new bug: mark `NOT_VALID` (or keep High with `waiver: { reason, owner }`). **Do not** list it as remaining `STILL_OPEN`.
   - User intent does **not** waive **Critical** (secrets, auth bypass, data loss) unless they explicitly accept that risk in writing.
   - Checklist: waived High → `N/A` or `PASS` with evidence “waived: &lt;user reason&gt;”, not `FAIL`.
5. Fill checklist items that apply to `meta.primaryKind`, `meta.checklistKinds` and `meta.surfaces` (scan/report list), including the general rows (GEN-_, HYG-1, OPEN-1) and surface rows (DEP-1, CI-_, INFRA-1, DB-1, UNIT-_, SEL-_, PERF-*, CON-1, MOB-1, A11Y-1) when they apply. Re-run the open pass (`references/open-review.md`) on the **new** lines only. Result: `PASS` | `FAIL` | `N/A`.
   - `FAIL` if the current PR still violates it (confirmed, not a dismissed scan FP).
   - `N/A` if the item does not apply (wrong stack, or not in this diff) — say why. UI locator/POM/Ant Design/k1 items are **N/A** on `api-testing`.
   - `PASS` only if you checked it and it holds.
6. Remaining issues: same Critical / High / Medium / Low tables as `/pr-code-review`. If a severity is 0, write **Critical: 0 — no critical findings.** (etc.).
7. Merge: remaining **Critical** → `DO NOT MERGE`. Remaining **High** (no Critical) → suggest fix; `MERGE WITH WAIVERS` and show `waiver` if present (else add reason + owner if leaving). Else `OK TO MERGE`. Remaining findings must include `currentCode` + `suggestedChange` so the PDF **Issue and suggested fix** section is filled. Always include kit **score** (`100 − 40×C − 10×H − 3×M (max −10) − 1×L (max −5)`, target 85).
8. **Always** write findings JSON and generate HTML/PDF (do not wait for `yes pdf`):

Write `reports/review-reports/pr-<n>/pr-<n>-rereview-findings.json`:

```json
{
  "kind": "re-review",
  "title": "PR #<n> re-review",
  "prUrl": "https://github.com/.../pull/<n>",
  "headCommit": "<short sha>",
  "mergeRecommendation": "DO NOT MERGE",
  "verdict": "CHANGES REQUESTED",
  "summary": "…",
  "residualRisk": "…",
  "scanNotes": "…",
  "previousFindings": [
    {
      "location": "file.ts:10",
      "title": "short title",
      "severity": "High",
      "fixGate": "mandatory",
      "status": "FULLY_FIXED",
      "evidence": "…"
    }
  ],
  "checklist": [
    {
      "id": "SEC-1",
      "gate": "mandatory",
      "group": "Security",
      "item": "No MFA/password/token fallbacks in git",
      "result": "PASS",
      "evidence": "No secret-fallback on added lines"
    }
  ],
  "findings": []
}
```

`findings` = issues **still open on this head** only (not the original list).

Then:

```bash
node scripts/code-review-report.mjs --scan reports/review-reports/pr-<n>/pr-<n>-rereview-scan.json --findings reports/review-reports/pr-<n>/pr-<n>-rereview-findings.json --out reports/review-reports/pr-<n>/pr-<n>-rereview --title "PR #<n> re-review" --pr-url <url>
```

9. Chat output (short): remaining C/H/M/L counts, checklist FAIL rows, merge verdict, **HTML and PDF paths** to attach.

Do not invent a vanity score. Optional mechanical score only if `pr_verifier_cli.py` actually printed one.

For the **final** file to attach (same checklist + remaining C/H/M/L, labeled Final report), run **`/review-report`**. Leave the first-pass `/pr-code-review` PDF unchanged.

$ARGUMENTS
