---
description: List the code-review kit commands, when to use each one, and where reports go
---

**Help only.** Do not run the scan, read the repo, or edit files. Print the sections below as they are (left-aligned tables), then stop. If the user named a command after `/review-help`, print only that command's row and its example.

## Code-review kit commands

| Command                                   | Who                | When                                        | What you get                                                                                                                                        |
| :---------------------------------------- | :----------------- | :------------------------------------------ | :-------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/verify-code`                            | Author             | Before push / before asking for review      | Mandatory / Recommended / Optional issues on your branch changes, push readiness, score                                                             |
| `/pr-code-review <pr-url>`                | Reviewer           | On a PR, before approve                     | Critical / High / Medium / Low tables, core & shared changes, merge recommendation, score; PDF on `yes pdf`                                         |
| `/address-review <pr-url>`                | Author             | After review comments (from people or bots) | Each comment marked VALID / NOT VALID; fixes only after you say **yes**                                                                             |
| `/re-review <pr-url>`                     | Reviewer           | After the author fixed comments             | Previous findings FIXED / PARTIAL / STILL OPEN, checklist PASS / FAIL / N/A, remaining issues, HTML/PDF                                             |
| `/review-report <pr-url>`                 | Reviewer           | Close-out                                   | **Final** attachable PDF (checklist + remaining issues)                                                                                             |
| `/verify-functional [pr-url]`             | Author or reviewer | UI automation changes                       | Helper reuse, data cleanup, hardcoded data, UI standards, shared config; always writes MD + PDF                                                     |
| `/update-rules`                           | Kit owner          | Every week or month                         | Turns valid review comments the kit missed (collected by `/address-review` and reviews) into new rules — proposes first, applies only after **yes** |
| `/dismiss-finding <rule> <path> <reason>` | Anyone             | A scan hit is a false positive              | Records it (with a reason and an expiry) so later scans stop reporting it                                                                           |
| `/review-help [command]`                  | Anyone             | Any time                                    | This list                                                                                                                                           |

## Where it runs

- **Cursor / Claude Code / Copilot Chat:** the same `/` commands (Copilot: prompt files in `.github/prompts/`).
- **Claude Code:** reviews run in the read-only `pr-reviewer` agent, so they cannot edit code.
- **GitHub Actions:** `.github/workflows/ai-pr-review.yml` (if installed) reviews every PR and posts a comment.

## Typical flow

```text
/verify-code                      → fix Mandatory → push → open PR
/pr-code-review <pr-url>          → reviewer posts comments
/address-review <pr-url>          → author fixes valid comments
/re-review <pr-url>               → reviewer checks the fixes
/review-report <pr-url>           → attach the final PDF to the PR
```

## What every review covers

- Detects the repo kind and stack first (frontend, backend, Playwright / Selenium / Cypress UI, API testing, mobile, performance, library, CI / infra) and asks when it is unsure.
- Reviews only added / changed lines on the latest PR head.
- Applies the stack lens + `general.md` + a lens for each area the diff touches (CI, Docker / IaC, database, unit, contract, accessibility …), then an open-review pass beyond the checklist (with web research when a search tool is available).
- Team rules: overlay files in `<repo>/.review/overlays/*.md` (see `.cursor/skills/code-review/overlays/README.md`).

## Useful extras

- Accepted exceptions: `.review/suppressions.yml` (rule, path, reason, owner, expires). False positives dismissed in reviews are learned in `<reports folder>/<repo>/learned-suppressions.yml`.
- PDF reports: `/pr-code-review`, `/verify-code`, `/address-review` and `/update-rules` end with **PDF? reply `yes pdf`** (PDF + `.md`, nothing on `no`); `/re-review`, `/review-report` and `/verify-functional` always write one. `/review-help` and `/dismiss-finding` need none.
- Pre-push check: `node <kit>/install.mjs --hook <repo|folder>` — the fast scan runs before every push and blocks Critical issues (`git push --no-verify` skips once).
- One-click fixes: `node scripts/post-review-comments.mjs --pr <n> --findings <findings.json> --scan <scan.json>` posts inline comments with GitHub suggestions.
- Team rules: `.review/overlays/*.md`.
- Trends: `node scripts/review-trends.mjs --root <folder>`.
- Kit version: shown in the scan header; a warning appears when an installed copy is older.

## Merge rules and score

- **DO NOT MERGE** only while a Critical remains. High left on purpose → **MERGE WITH WAIVERS** (reason + owner).
- Score = `100 − 40×C − 10×H − 3×M (max −10) − 1×L (max −5)` (target 85).

## Reports

| Command                                                              | Folder                                                              |
| :------------------------------------------------------------------- | :------------------------------------------------------------------ |
| `/pr-code-review`, `/re-review`, `/review-report`, `/address-review` | `reports/review-reports/pr-<n>/`                                    |
| `/verify-code`                                                       | `reports/review-reports/verify-<branch>/`                           |
| `/verify-functional`                                                 | `reports/review-reports/pr-<n>/functional-*` or `functional-local/` |

After `install.mjs --global`, reports go to one folder outside your repos — `C:\work\review-reports\<repo>\pr-<n>\run-<n>\` by default. Each review gets a new `run-<n>` folder (`latest.txt` names the newest), and a report made again in the same run is saved as `_2`, `_3` … — nothing is replaced. Per-repo installs and CI keep them in `reports/review-reports/` and keep only the latest review. The scan header shows the folder (`Reports folder:`).

## Without the chat (scripts, no LLM)

```bash
node scripts/code-review-scan.mjs --repo <git-root> --pr <n> --markdown
node scripts/code-review-scan.mjs --repo <git-root> --local --base origin/main --markdown
```

$ARGUMENTS
