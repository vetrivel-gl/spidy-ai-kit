## Code standards check (paste into project AGENTS.md for Cursor, or CLAUDE.md for Claude Code)

| Role                    | Command                                                                           |
| ----------------------- | --------------------------------------------------------------------------------- |
| Author (before push)    | `/verify-code` — fix **Mandatory** issues locally                                 |
| Reviewer (on PR)        | `/code-review <url>` — formal review + merge recommendation                       |
| Reviewer (after fixes)  | `/re-review <url>` — checklist PASS/FAIL/N/A + remaining C/H/M/L; attach HTML/PDF |
| Reviewer (close-out)    | `/review-report <url>` — **final** attachable PDF (checklist + remaining C/H/M/L) |
| Author (after comments) | `/address-review <url>` — VALID vs NOT VALID; fix only after **yes**              |

`/re-review`: if the user says a change is **intentional / expected**, treat it as a waiver (`NOT_VALID` or waived High) — do not keep failing it. Critical (secrets/authz/data loss) still blocks unless they explicitly accept that risk.

**Review/verify only** by default — do not edit or commit unless asked.

```bash
node scripts/code-review-scan.mjs --repo <git-root> --local --base origin/main --markdown
node scripts/code-review-scan.mjs --repo <git-root> --pr <url-or-number> --markdown
```

<<<<<<< Updated upstream
Scope: **latest head** + **`reviewIndex` `addedLineRanges` only**. Ignore `deletedIndex`, deleted code, and unchanged file body. If `meta.headMatchesLocal` is false, do not treat on-disk files as the PR.

Follow `.cursor/skills/code-review/` (standards, playwright-typescript, and the project overlay when the scan lists one). Separate Critical/High/Medium/Low tables; tag Mandatory/Recommended/Optional. Each finding: `path:line`, Current code, Suggested change. Redact secrets in evidence. **DO NOT MERGE** only if Critical remains. High may be left with a documented reason (`MERGE WITH WAIVERS`). Report kit score `100 − 40×C − 10×H − 3×M (max −10) − 1×L (max −5)` (target 85).
=======

Follow `.cursor/skills/code-review/` (Cursor) or `.claude/skills/code-review/` (Claude Code) (standards, playwright-typescript, and the project overlay when the scan lists one). Separate Critical/High/Medium/Low tables; tag Mandatory/Recommended/Optional. Each finding: `path:line`, Current code, Suggested change. Redact secrets in evidence. Do not push/approve while Mandatory findings remain.

> > > > > > > Stashed changes

Script-first: scan/report are Node (no LLM). After review, PDF via `scripts/code-review-report.mjs` + `findings.json` (see `code-review/findings.example.json`).
