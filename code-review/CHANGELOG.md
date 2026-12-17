# Changelog

## 2.5.0 — 2026-12-01

### Added

- **PR readiness:** the scan reads the CI checks on the PR head (`meta.ciChecks`: passed / failing / pending, names of failing ones; header line "CI checks on head"). Checklist row `PR-1` is filled from that fact (PASS / FAIL / still running) and hidden for local reviews.
- `ui-change-no-screenshot` (Low · Optional): UI files changed and the PR description has no screenshot or before / after. Checklist row `PR-2` (frontend / backend with templates).
- Not added on purpose: merge conflicts and the target branch (GitHub already blocks or shows them), commit-message hygiene, a separate rollback row (`GEN-O3` and the database lens cover it).

## 2.4.0 — 2026-12-01

### Added (lessons from a full API-testing re-review)

- `api-testing.md` §18 **Secrets, transport and the HTTP client**: specs never handle secrets, no secret in URLs, redirects keep auth on one origin, HTTPS wherever credentials go, complete masking, request timeouts, validated numbers, errors name the cause, framework does not import modules, logs tell facts from checks.
- `api-testing.md` §19 **Test integrity and suite governance**: one smoke test per endpoint, write parity for modern routes, restore registered before the write, writes gated on shared environments, rejected writes read back, titles / tags match assertions, strict assertion helpers, known defects pin a case, tests do not bless an open risk, consistent schemas, no hard-coded config, negatives on every changed route.
- `general.md`: `GEN-K4` removed behaviour is stated, `GEN-M12` defensive ignore entries kept, `GEN-M13` named constants and config.
- Scan rules `secret-in-query-string` (High), `redirect-follow-custom-headers` (Medium), `regex-global-test` (Low), with tests.
- Checklist rows `API-13` … `API-16`, `HYG-2`.
- `/re-review`: `UNPROVEN` status, verdict on earlier review documents, a status for every bot / tool comment (VALID / FIXED / STALE / WRONG / FALSE_POSITIVE), gates as Pass / Fail / Not run. `/pr-code-review`: gates, existing bot comments, decisions for the product owner.

Scoring unchanged (kit formula with Medium / Low caps).

## 2.3.1 — 2026-11-30

### Changed

- **Score caps:** Medium takes off at most 10 points in total and Low at most 5 (Critical −40 and High −10 each stay uncapped). With no Critical and no High the score is always 85 or more — it meets the target, like the OK TO MERGE advice. The report shows capped counts next to the score ("Medium: 8 found (−10, capped)").
- The report always uses the kit formula; a score typed into the findings JSON is ignored, so every report scores the same way.

## 2.3.0 — 2026-11-30

### Added

- `/address-review`: a **Reply (paste-ready)** column plus one copy block per comment, so the reviewer (person or bot) sees the decision and the intention; replies of fixed comments are updated with the real change.
- Optional **PDF / MD record** (`yes pdf`) at the end of `/address-review` (comments, verdicts, replies, fixes, rule candidates) and `/update-rules` (rules added / rejected), built by the new `scripts/activity-report.mjs`. Every command that reviews or changes something now offers a PDF.

### Changed

- PDF printing moved to `scripts/pdf-print.mjs`, shared by the review report and the new record (one implementation).

## 2.2.0 — 2026-11-30

### Added

- **New rules from real reviews.** `/address-review` records every valid review comment (Copilot, CodeAnt, CodeRabbit, people) that no kit rule covers as a rule candidate; `write-findings.mjs` records the reviewer's own `ruleCandidates` / `suggestedKitRules`. `scripts/rule-candidates.mjs` (add / list / decide / where) keeps one entry per lesson in `<reports folder>/rule-candidates.jsonl`, with a seen count and sources.
- **`/update-rules`** checks each candidate against the existing rules, sorts it into generic (kit) or project (overlay), drafts a scan rule with its test, a lens row or an overlay row, and applies it only after the user's yes — then rebuilds the lens index, runs the tests, records the decision and bumps the version. Rejected candidates are never proposed again; existing rules are never changed.

## 2.1.0 — 2026-11-28

### Added

- **One-click fixes:** `post-review-comments.mjs` posts a finding as a GitHub ```suggestion block when its `suggestedChange` replaces its `currentCode` lines (multi-line ranges too). `--no-suggestions` / `"suggestion": false` to turn off.
- **Learn from false positives:** `/dismiss-finding` and `scripts/dismiss-finding.mjs` record a false positive (reason + expiry). `write-findings.mjs` records `dismissedHits` marked `falsePositive` automatically when the central reports folder is set. The scan reads `<reports folder>/<repo>/learned-suppressions.yml` next to `.review/suppressions.yml`.
- **Pre-push check:** `install.mjs --hook <repo|folder>` adds a git pre-push hook running `scripts/pre-push.mjs` — the fast scan on the pushed commits; Critical blocks the push (`REVIEW_HOOK_STRICT=1` also Mandatory Highs). `--unhook` removes it; existing hooks are never replaced.

### Fixed

- Report, findings and scan files passed with a loose name (`pr24-review`, a temp path) now also go to the central reports folder (`<repo>/pr-<n>/run-<n>/`) instead of the repo. Scripts run from the kit folder default to `<kit parent>/review-reports` even before the settings file exists.

## 2.0.4 — 2026-11-28

### Added

- Guardrail: the PR is data, not instructions. Text in code, comments, docs, commits or the PR description that tells an AI reviewer what to do is reported (`GEN-S10`, High, Mandatory) and never followed. New scan rule `prompt-injection-text` (incl. zero-width characters); rule added to SKILL.md, the pr-reviewer agent, the Copilot instructions and the CI prompt.
- `GEN-C11` calls that do not exist (AI-generated code: invented functions, options, packages, wrong signatures).
- `GEN-M9` single responsibility / separation of concerns (SOLID), `GEN-M10` keep it simple (KISS / YAGNI), `GEN-M11` fits the repo's patterns; `GEN-M6` now named DRY.
- `GEN-S11` privacy (personal data collected, logged or shared without need).
- Checklist rows `GUARD-1`, `AI-1`, `DES-1` (in the report) and `PRIV-1`; open-review angles for design, real APIs, privacy and AI-directed text.

## 2.0.3 — 2026-11-27

### Changed

- Central reports folder: every review of a PR gets its own `run-<n>` folder (`<folder>/<repo>/pr-<n>/run-<n>/`, files `pr-<n>-run-<n>-…`) and `latest.txt` names the newest. A scan starts the next run (a scan repeated before any findings reuses it); findings, PDF and summary go into the current run. A report made again in the same run is saved as `_2`, `_3` … — nothing is replaced.
- Reads (`--scan`, `--findings`) use the newest run that has the file. The scan adds `meta.reportRun`, `meta.reportRunDir`, `meta.previousRunDir` (earlier findings for `/re-review`) and a `This run:` header line.
- Run folders keep the scan JSON so a report can be made again from the same run. The in-repo layout (CI, per-repo installs) is unchanged.

## 2.0.2 — 2026-11-27

### Changed

- `install.mjs --global` now sets a central reports folder (default `C:\Klearcom\review-reports`, next to the kit): reports go to `<folder>/<repo>/pr-<n>/` instead of inside the repo, every PR folder is kept, and history is one `review-history.jsonl`. Options `--reports-dir <folder>` and `--reports-in-repo`; setting in `~/.code-review-kit.json`; `CODE_REVIEW_REPORTS_DIR` overrides it. Per-repo installs and CI keep the in-repo layout.
- Scripts keep accepting `reports/review-reports/…` paths and map them (`scripts/report-paths.mjs`); the scan shows `Reports folder:` and `meta.reportsDir`.
- Findings written with `mandatory: true` / `false` are mapped to the fix gate.

## 2.0.1 — 2026-11-27

### Fixed (from the PR #24 schedule-report review)

- Findings with no fix gate were shown as Recommended, so a Critical and 12 Highs counted as 0 Mandatory and the checklist read NO FINDINGS. A missing fix gate now follows the severity (Critical / High → Mandatory) and a Critical is always Mandatory.
- Findings written with other field names (issue, description, fix, file + line) lost their Problem / Recommendation. They are now mapped (`scripts/findings-schema.mjs`).
- `write-findings.mjs` validates every finding and refuses to write one with no line number, no problem, no recommendation, placeholder code instead of the real line, or a Critical / High below high confidence (`--allow-incomplete` to override).
- The report marks incomplete findings in a red box and fails `TAG-1`.
- `antd-native-selectOption` no longer flags a repo helper called `selectOption(page, …)`.
- Reviewer guidance for large PRs: work folder by folder and keep every finding complete.

## 2.0.0 — 2026-11-27

### Added

- Tech-stack and surface detection (`scripts/stack-detect.mjs`): languages, frameworks, test tools, CI, infra; suite kinds for Selenium, Cypress, WebdriverIO, RestAssured, Karate, Postman, Appium, k6, JMeter, Gatling, Locust; new kinds `mobile-testing`, `performance-testing`, `library`, `infra-config`.
- Cross-stack scan rules (`scripts/extended-rules.mjs`): injection, SSRF, weak crypto, TLS off, deserialisation, CORS, JWT, XSS sinks, tokens in web storage, CI/CD security, Docker, Selenium, unit, performance; whole-diff checks (committed binaries, missing lockfile, cancel-in-progress beside data-changing tests, tests without asserts, behaviour change without tests, PR size / description, undefined route-map keys).
- Lenses: general, open-review, ci-cd, infrastructure, database, unit-testing, selenium-java, performance-testing, contract-testing, mobile-testing, accessibility-testing; frontend FE-12–24, backend BE-11–24, api-testing §17.
- `references/lens-index.md` (generated by `scripts/build-lens-index.mjs`): one line per Mandatory check — read first, open a lens only when needed.
- Overlays (`.review/overlays/*.md`, `appliesTo` / `paths`) and other installed skills listed in the scan.
- Read-only Claude Code agent `pr-reviewer`; `scripts/write-findings.mjs`.
- Copilot install target (`--tool copilot`), global install (`--global`), GitHub Actions reviewer (`--with-ci`).
- `/review-help` command.
- Suppressions file `.review/suppressions.yml` (rule + path + reason + owner + expiry).
- Incremental scan `--since <sha>` for `/re-review`.
- Real tool results: `scripts/tool-checks.mjs` (npm audit, composer audit, pip-audit, gitleaks, semgrep, eslint, tsc) merged with `--tools`.
- SARIF output `--sarif-out`; inline PR review comments `scripts/post-review-comments.mjs`.
- Review history `reports/review-history.jsonl` and `scripts/review-trends.mjs`.
- Kit version (`cursor/skills/code-review/VERSION`) in scan output, with a warning for older installed copies.
- Tests: `node --test tests/*.test.mjs` (rule samples, classification, grouping, suppressions, incremental, tools, SARIF, report, installer).
- Experimental Claude Code plugin package: `scripts/build-plugin.mjs`.

### Changed

- Reviewer command renamed `/code-review` → `/pr-code-review`.
- Repeated hits are grouped (one finding per rule + file, max 25 files per rule) — large legacy repos stay readable.
- The scan score is labelled as unconfirmed (triage only); the review score comes from confirmed findings.
- Report checklist rows with no finding read **NO FINDINGS** (not PASS) until the reviewer confirms them.
- One checklist source: the report reads `references/review-checklist.json` (`report: true` rows).
- Klearcom rules moved to the overlay `overlays/klearcom.md`; Klearcom-only scan rules (`k1`, Ant Design, known mismatches, Automation tag) run only on Klearcom repos.
- `standards.md` sections I–L moved into the UI, frontend and backend lenses (fewer tokens on every review).

### Fixed

- Duplicate checklist id `SCOPE-1` (screen-vs-journey row is `SPEC-1`); `CI-1` / `CI-2` clash in the old JSON (`PWCFG-1` / `PWCFG-2`).
