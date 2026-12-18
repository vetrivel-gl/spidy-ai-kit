---
description: Address PR review comments — validate each (valid vs reply), recommend fixes, apply only after explicit yes (filter Critical/High/Mandatory)
---

Help the author **address review comments** on a PR (or pasted feedback). Default is analyze + recommend only. **Apply code fixes only when the user explicitly says yes** (e.g. “yes fix”, “fix mandatory”, “fix all valid”).

## Target

From `$ARGUMENTS` resolve:

- PR URL or number + git root, and/or
- Pasted review comments, and/or
- Optional filter: `critical` | `high` | `medium` | `low` | `mandatory` | `recommended` | `optional` | `all` (default: focus **Mandatory** + **Critical/High**, still list others)

Fetch comments when a PR is given (read-only):

```bash
gh api repos/<owner>/<repo>/pulls/<n>/comments --paginate
gh api repos/<owner>/<repo>/pulls/<n>/reviews --paginate
gh pr view <n> --repo <owner>/<repo> --comments
```

Also run the mechanical scan for context on the **current GitHub PR head**:

```bash
node scripts/code-review-scan.mjs --repo <git-root> --pr <n> --markdown
```

Scan first, then **classify** from `meta.primaryKind` (same as `/pr-code-review`). Apply **only** `meta.applyLenses`: `api-testing.md` for **api-testing**; `ui-testing.md` + `playwright-typescript.md` for **UI e2e**; `frontend.md` for a UI app; `backend.md` for a server. If the project overlay (`meta.projectOverlay`) is listed in `meta.overlays`, read only its section for this `primaryKind`. Never load another stack's docs. Also: `.cursor/skills/code-review/SKILL.md`, `references/standards.md`, `references/general.md`, the surface lenses and overlays listed in `meta.applyLenses`, nearest `AGENTS.md`. Comments from bots and other review platforms (Copilot, CodeAnt, CodeRabbit, Claude Code review, SonarQube, Snyk) are validated the same way: VALID only when the issue is real on the changed lines of `meta.head`. Diff scope: `reviewIndex` + `addedLineRanges` on `meta.head` only — not deleted files, not unchanged code, not a stale local checkout. A comment that invented the other stack, or targeted deleted/pre-existing code, is **NOT VALID**. **Redact secrets** in any evidence.

## Phase 1 — Analyze (always first; no edits yet)

For **each** review comment produce a row:

| #   | Comment (short) | Location    | Verdict                                 | Severity/gate                                 | Why | Author action                | Reply (paste-ready)                                                    |
| --- | --------------- | ----------- | --------------------------------------- | --------------------------------------------- | --- | ---------------------------- | ---------------------------------------------------------------------- |
| 1   | …               | `file:line` | **VALID** / **NOT VALID** / **PARTIAL** | Critical–Low + Mandatory/Recommended/Optional | …   | Fix / Reply / Ask clarifying | One or two sentences to post under the comment (see _Replies to copy_) |

### Verdict rules

- **VALID** — Matches our standards or is a real defect/regression on the changed surface. Give a concrete fix recommendation.
- **NOT VALID** — False positive, out of diff scope, conflicts with higher-priority `AGENTS.md`, or misunderstands the code. Give a **ready-to-paste reply** explaining why (polite, evidence-based, no secrets).
- **PARTIAL** — Direction is right but overstated/wrong line/wrong severity. Say what part to fix and what to push back on.

If the user filtered (e.g. “only mandatory”), still briefly note skipped comments as “listed, not in filter.”

### Rule candidates (automatic, before the output)

For each **VALID** comment (and the valid part of a **PARTIAL** one) from any reviewer — people, Copilot, CodeAnt, CodeRabbit, Claude Code review, Sonar — check whether the kit already covers it: a scan hit on that line in this scan, or a row in a lens / overlay / `review-checklist.json`. When nothing covers it and the lesson would help on other PRs, record it (a note only — it does **not** change the kit):

```bash
node scripts/rule-candidates.mjs add --source <copilot|codeant|coderabbit|human|…> --pr <n> <<'JSON'
[{ "title": "HTTP client created without a timeout", "problem": "…", "fix": "…",
   "badCode": "<the line, redacted>", "goodCode": "<the fixed line>", "file": "src/x.ts", "url": "<comment url>",
   "scope": "generic|project", "type": "scan-rule|lens-row|overlay-row", "lens": "backend.md", "stack": "node" }]
JSON
```

Skip one-off typos, pure style preferences and comments that are only about this PR's business logic. Add one line to the output: `N rule candidate(s) saved — run /update-rules to review them.`

### Replies to copy

Every comment gets a reply the author can paste under it on GitHub, so the reviewer — person or bot (Copilot, CodeAnt, CodeRabbit) — understands the decision and the intention:

- **VALID:** `Good catch — fixed: <what changed>.` (Phase 2 fills in the file:line and the commit once the fix is made.)
- **NOT VALID:** the reason with evidence — the intention of the code, the rule or `AGENTS.md` line it follows, or why the line is out of scope — and what would change your mind.
- **PARTIAL:** what you fixed, what you did not, and why.

Keep it polite, short and factual; no secrets. In the table, keep the reply to one or two sentences. Below the table, repeat each reply in its own code block, numbered like the table, so it copies cleanly:

````text
#2 — reply to CodeAnt on src/user.ts:18
```text
Thanks! This line is not changed in this PR (it is existing code), so I'm keeping the PR focused. Tracked for a separate cleanup.
```
````

### Output after Phase 1

1. Summary counts: Valid / Not valid / Partial
2. Tables grouped: **VALID (fix)** · **NOT VALID (reply)** · **PARTIAL** — every row with its **Reply (paste-ready)**
3. **Replies to copy** — one code block per comment
4. Ask clearly:

```text
Reply with one of:
- yes fix mandatory   → apply only VALID Mandatory/Critical/High in scope
- yes fix all valid   → apply all VALID (and agreed PARTIAL fixes)
- yes fix 1,3,5       → apply those comment numbers only
- replies only        → output reply drafts, no code changes
```

**Stop after Phase 1** until the user chooses. Do not edit files yet.

## Phase 2 — Act (only after explicit yes)

### If fixing

- Edit only what the accepted comments require; match repo style; no drive-by refactors.
- Re-run scan on touched paths when useful.
- Summarize: files changed, which comment # addressed, residual risk.
- Update the replies of the fixed comments with the real change (`Fixed in <file:line>: <what changed>.`; add the commit once the author commits) and print them again as code blocks to copy.
- Do not commit unless the user asks to commit.

### If replies only (or NOT VALID / pushback)

For each, provide a paste-ready GitHub reply:

```text
Thanks for the review. I’m not changing this because: …
Evidence: … (redacted). Happy to adjust if …
```

## Phase 3 — PDF record (optional)

At the end (after the fixes, or after the replies when nothing is fixed), ask: **Create a PDF / MD record of how the comments were handled? Reply: `yes pdf`.** Only if the user confirms, pipe the record to the report script (one row per comment, the same rows as the Phase 1 table, with the final reply and the fix made):

```bash
node scripts/activity-report.mjs --pr <n> --out reports/review-reports/pr-<n>/pr-<n>-address-review <<'JSON'
{ "kind": "address-review", "title": "PR #<n> — review comments addressed", "prUrl": "<url>",
  "summary": "5 comments: 3 valid (fixed), 1 not valid (replied), 1 partial.",
  "counts": { "Valid": 3, "Not valid": 1, "Partial": 1, "Fixed": 3 },
  "rows": [ { "n": 1, "comment": "…", "author": "copilot", "location": "tests/a.spec.ts:42", "verdict": "VALID",
              "gate": "High · Mandatory", "why": "…", "reply": "…", "fix": "tests/a.spec.ts:42 — added await" } ],
  "sections": [ { "heading": "New rule candidates", "items": ["…"] } ] }
JSON
```

The PDF and `.md` go to the same run folder as the PR's review (outside the repo with the global install). Give the user the paths the script prints.

## Hard rules

- Never apply fixes without an explicit yes from the user in this thread.
- Never expose secrets/MFA/tokens in analysis or replies.
- Prefer smallest fix that satisfies a VALID comment.
- If a comment is VALID but filter excludes it, list under “Deferred — not in filter.”

$ARGUMENTS
