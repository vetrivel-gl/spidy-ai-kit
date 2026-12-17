---
description: Record a scan hit as a false positive so later reviews stop reporting it (needs a reason; expires)
---

Record a **false positive** so the scan stops reporting it. Do not edit the code under review.

1. Find the hit the user means (rule id, `path:line`, line text) in the latest scan / findings JSON, or ask once.
2. Confirm it is really a false positive. If it is a real issue, say so and stop — do not hide real problems.
3. Run (one line per hit; `--contains` = a short, exact piece of that line so only this line is silenced):
   ```bash
   node scripts/dismiss-finding.mjs --rule <rule-id> --path <file> --contains "<text on the line>" --reason "<why it is not a problem>"
   ```
   - Silence a rule for a whole folder instead: `--path "tests/fixtures/**"` without `--contains`.
   - Share with the team (saved in the repo as `.review/suppressions.yml`, commit it): add `--shared`.
   - Default expiry is 180 days (`--days <n>` or `--expires YYYY-MM-DD`).
4. Reply with the file it was written to and the expiry date. One line.

Reviews do this automatically for hits they dismissed as false positives (`dismissedHits` in the findings JSON) when the central reports folder is set.

$ARGUMENTS
