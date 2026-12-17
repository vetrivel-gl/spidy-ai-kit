---
description: Turn collected rule candidates (valid review comments the kit missed) into new kit rules — proposes, then applies only after your yes
---

Grow the kit from real reviews. Candidates are lessons from **valid** review comments (CodeAnt, Copilot, CodeRabbit, people, the kit's own open review) that no kit rule covered. They are collected automatically by `/address-review` and by reviews (`suggestedKitRules`). This command turns them into rules — **only after the user says yes**.

This command edits the **kit** (not the repo under review). In Claude Code, run it in the main session, not in the read-only `pr-reviewer` agent.

## Phase 1 — Propose (always first; no edits)

1. Find the kit and the candidates:
   ```bash
   node scripts/rule-candidates.mjs where
   node scripts/rule-candidates.mjs list --status pending --json
   ```
   No pending candidates → say so in one line and stop.
2. For **each** candidate, check that the kit does not already cover it. Search the kit folder: rule ids in `scripts/code-review-scan.mjs` (`RULES`) and `scripts/extended-rules.mjs` (`EXTENDED_RULES`), the rows of `cursor/skills/code-review/references/*.md`, the overlays in `cursor/skills/code-review/overlays/`, and `references/review-checklist.json`. Already covered → propose **reject (duplicate of `<id>`)**. Covered only in part → propose a **new** row that names the gap; never rewrite or delete an existing rule.
3. Decide the **scope**:
   - **generic** — correct for every repo of that stack (or every repo), whatever the team's conventions;
   - **project** — depends on one team's names, helpers, branches or environments → it goes into that team's overlay (the project overlay in the user-level overlays folder, `~/.ai-kit/review-overlays/<reviewOverlay>.md`, started from `_template.md`; never in the kit).
   - Not clearly correct, too vague, or seen once with little evidence → propose **reject** or **keep pending**, with the reason.
4. Decide the **form**:

   | Form            | When                                                                   | Where                                                                                                                  |
   | --------------- | ---------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
   | **scan rule**   | A pattern a regex can find on one added line, with few false positives | `scripts/extended-rules.mjs` (`EXTENDED_RULES` + `EXTENDED_FIX_GATES`) + a test row in `tests/extended-rules.test.mjs` |
   | **lens row**    | Needs judgement                                                        | the matching `references/<lens>.md` table (`general.md` for any stack), next free id in that section                   |
   | **overlay row** | Project-only                                                           | the team overlay table                                                                                                 |

   Optionally map it to a checklist row (`rules` / `scanRules` in `review-checklist.json`). Do not add new `report: true` rows unless the user asks.

5. Draft the **exact** change for each candidate: the rule object (id, severity, stacks, pathTest, test, skip, hint) and its test row — at least two lines that must hit (from the candidate's bad code, redacted) and two that must not (the fix and a common safe form) — or the full table row (id, gate, check, flag when).
6. Show one table, then the drafts, then ask:

   | #   | Candidate | Seen | From             | Scope   | Form        | Where                        | Proposal                                            |
   | --- | --------- | ---- | ---------------- | ------- | ----------- | ---------------------------- | --------------------------------------------------- |
   | 1   | …         | 3    | codeant, copilot | generic | scan rule   | extended-rules.mjs           | add `http-client-no-timeout` (Medium · Recommended) |
   | 2   | …         | 1    | copilot          | project | overlay row | review-overlays/<project>.md | add …                                               |
   | 3   | …         | 2    | human            | —       | —           | —                            | reject: duplicate of `GEN-C6`                       |

   ```text
   Reply with one of:
   - yes all          → apply every proposal (rejects are recorded too)
   - yes 1,3          → apply those numbers only (the rest stay pending)
   - reject 2         → never propose it again
   - no               → change nothing
   ```

**Stop after Phase 1.** Do not edit any file until the user answers.

## Phase 2 — Apply (only after an explicit yes)

1. Apply only the accepted proposals, in the kit folder from step 1. Add rules; never change or remove existing ones.
2. Regenerate the index and run the tests:
   ```bash
   node scripts/build-lens-index.mjs
   node --test tests/*.test.mjs
   ```
   A new rule that fails its own test, or breaks another test, is taken out again and reported — never weaken a test to make it pass.
3. Record the decisions:
   ```bash
   node scripts/rule-candidates.mjs decide --id RC-… --status added --rule <new-rule-id>
   node scripts/rule-candidates.mjs decide --id RC-… --status rejected --note "<reason>"
   ```
4. Bump the patch number in `cursor/skills/code-review/VERSION` and add a `CHANGELOG.md` entry: "Rules from review comments: …" (rule id, form, where it came from).
5. Reply with: rules added (id · form · file), candidates rejected, tests result, and the next steps — re-run `node <kit>/install.mjs --global` so every repo gets the rules, and commit the kit on a branch.

## PDF record (optional)

After Phase 2 (or after a `no`), ask: **Create a PDF / MD record of this rule update? Reply: `yes pdf`.** Only if the user confirms:

```bash
node scripts/activity-report.mjs --out reports/review-reports/update-rules/update-rules <<'JSON'
{ "kind": "update-rules", "title": "Kit rules updated — <version>", "summary": "3 candidates: 2 added, 1 rejected. Tests: 106 pass.",
  "counts": { "Added": 2, "Rejected": 1, "Pending": 0 },
  "rows": [ { "id": "RC-…", "candidate": "…", "seen": 3, "from": "codeant, copilot", "scope": "generic", "form": "scan rule",
              "where": "extended-rules.mjs", "decision": "added", "rule": "http-client-no-timeout" } ] }
JSON
```

## Hard rules

- Nothing becomes a rule without an explicit yes in this thread.
- Generic only when it is correct for every repo of that stack; otherwise it goes into the team overlay.
- Never edit or delete an existing rule here; propose a new, narrower rule instead.
- Redact secrets, emails and tokens in rules, tests and the changelog.
- Every scan rule gets a test with lines that must hit and lines that must not.

$ARGUMENTS
