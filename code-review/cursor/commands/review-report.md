---
description: Final attachable review report — checklist verified (mandatory + optional), remaining Critical/High/Medium/Low, merge verdict, HTML/PDF
---

**Final report only.** Do not edit product code. Do not change the `/pr-code-review` first-pass PDF.

This is the **close-out** document to download and attach. It is not a second rulebook.

Use when you need the file to send: what we verified, whether C/H/M/L remain, merge verdict.

## vs other commands

| Command              | Purpose                                                                     | Attach?                                     |
| -------------------- | --------------------------------------------------------------------------- | ------------------------------------------- |
| `/pr-code-review`    | First-pass findings                                                         | Optional (`yes pdf`) — leave that PDF as-is |
| `/re-review`         | After fixes: verify blockers + fill checklist                               | Yes (working re-review PDF)                 |
| **`/review-report`** | **Final** HTML/PDF from the latest re-review (or a fresh close-out if none) | **Always** — this is the attach file        |

## Target

PR URL/number from the user message.

Findings (first match wins):

1. Path the user gives
2. `reports/pr-<n>-rereview-findings.json`
3. `reports/pr-<n>-findings.json` **only if** it already has `checklist`

## Mandatory workflow

1. Review-only. Redact secrets. Use kit score only (`100 − 40×C − 10×H − 3×M (max −10) − 1×L (max −5)`, target 85) — do not invent a different scale.
2. **Always confirm GitHub’s latest head** (`gh pr view --json headRefOid` or a fresh `--pr` scan `meta.head`).
   - Reuse `reports/pr-<n>-rereview-findings.json` **only if** its `headCommit` equals that SHA (full or unique prefix) **and** the user did not ask to re-check current head.
   - If the SHA differs, the JSON is stale: follow `/re-review` on the **current** head (new `--pr` scan), then write `kind: "final"`. Do not copy remaining findings from an old commit.
3. **If a matching re-review JSON exists:**
   - Copy/write `reports/pr-<n>-final-findings.json` with `"kind": "final"`, title `PR #<n> final review report`, same `checklist`, `previousFindings`, remaining `findings` (include `currentCode`, `suggestedChange`, and `waiver` if leaving High), merge verdict, `headCommit` from the matching scan.
   - Remaining findings must still sit on `reviewIndex.addedLineRanges` for that head — drop any that cite deleted files or unchanged pre-existing lines.
   - Drop findings the user already marked **intentional / expected** (waived / `NOT_VALID`). Do not resurrect them as remaining issues.
   - Generate HTML/PDF immediately (no `yes pdf`).
4. **If no checklist JSON exists or head does not match:** follow `/re-review` (scan current head, fill every mandatory **and** optional checklist item, remaining C/H/M/L, previous-finding status), then write `kind: "final"` and generate the final PDF. Do not skip Optional rows.
5. Report command:

```bash
node scripts/code-review-report.mjs --scan <scan-if-present> --findings reports/pr-<n>-final-findings.json --out reports/pr-<n>-final --title "PR #<n> final review report" --pr-url <url>
```

Prefer `--scan reports/pr-<n>-rereview-scan.json` when that file exists.

6. Chat output (short): remaining C/H/M/L YES/NO, checklist FAIL rows (if any), **score N/100**, merge verdict, **head SHA**, **HTML and PDF paths**. Tell the user to attach `reports/pr-<n>-final.pdf` (or `.html`).

Merge line (keep it simple):

- Remaining **Critical** → **DO NOT MERGE**
- Remaining **High** only → **Suggest fix**. If a `waiver` is present, show it; else say add waiver (reason + owner) if leaving
- Else → **OK TO MERGE**

The final PDF must include:

- Remaining **Critical / High / Medium / Low** still present? YES/NO
- **Mandatory checklist verified** (PASS / FAIL / N/A)
- **Optional checklist verified** (PASS / FAIL / N/A)
- Previous findings status (if available)
- Remaining issue tables + merge recommendation + action hint / waivers
- Bottom **Issue and suggested fix** (current code + suggested change) for remaining findings

Leave `reports/pr-<n>-review.pdf` (first-pass `/pr-code-review`) untouched.

$ARGUMENTS
