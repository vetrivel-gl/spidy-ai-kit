# AI command rules (all tools)

Applies to **Cursor**, **Claude**, and **Copilot** for **every** slash command.

**Chat (strict):** Short. Tables and bullets. Exact plan / preview / result only. No extra paragraphs, no recap of these rules, no kit tutorial. If they need more, they will ask.

More examples: [`docs/examples/good-vs-bad.md`](examples/good-vs-bad.md).

---

## Output style (all commands)

| Rule                                         | What it means                                                                                                                                      |
| -------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Tables over prose**                        | Any list of 2+ items → table with columns. Never a wall of bullets.                                                                                |
| **Bullets over paragraphs**                  | If not a table, ≤ 3 short bullets. Never a paragraph unless the user asked "explain".                                                              |
| **One question at a time**                   | Ask **one** thing: `yes / no / skip`, `A / B`, or a value. Never a multi-part list.                                                                |
| **Confirmation gates are explicit**          | Before create/edit/push/PR: preview → stop → wait for `yes / apply / go / continue`. `Status: Ready` in a plan is **not** approval to write files. |
| **Report what you did, not what you can do** | After apply: list files changed with a one-line reason each. No feature tour, no "next you could…".                                                |
| **Say what you decided and why**             | Every assumption in one line: _"Chose X because `path/file` already does it that way."_ If wrong, one word from the user reverts it.               |
| **No unsolicited work**                      | Do not generate tests, docs, refactors, or "helpful" extras. Do them only when the user runs the command for them.                                 |
| **Learn from prior cases**                   | Before proposing changes, skim [`docs/examples/good-vs-bad.md`](examples/good-vs-bad.md).                                                          |

---

## Efficiency & scope rules (read first)

| #       | Rule                               | What it means in practice                                                                                                                                                                                                                                                                                                         |
| ------- | ---------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **0.A** | **Changed files only — tests**     | Test commands write tests for changed files only: uncommitted and untracked files, `git diff --name-only <base>...HEAD`, and `docs/reports/<TICKET>-test-scope.md` when it exists. A file does not need a commit. **Read caps:** UI / API / regression ≤ 2 specs + 2 page objects.                                                |
| **0.B** | **Changed files only — review**    | `/verify-code` and `/check` use staged, unstaged, untracked, and branch commits. They do not review unchanged existing files. Coverage is for those files only. Threshold: `sdlc.config.json` `coverage_min_pct` (default 80).                                                                                                    |
| **0.C** | **Changed files only — run tests** | Run the runner on changed test files only, unless the user says "run all".                                                                                                                                                                                                                                                        |
| **0.D** | **User input is authoritative**    | A fact the user gave is the source — do not re-search to "verify". Cite once, continue.                                                                                                                                                                                                                                           |
| **0.E** | **No duplicate searches**          | Do not repeat a search already run this session. If inconclusive once → **ask**.                                                                                                                                                                                                                                                  |
| **0.F** | **Answer questions directly**      | A plain mid-command question → 1–3 lines first, then resume the command.                                                                                                                                                                                                                                                          |
| **0.G** | **Anti-hallucination**             | Never invent acceptance criteria, paths, APIs, coverage, or lint output. Every number from a real run. Where the repo has no rule, standard practice for the detected tool is allowed and labelled `assumption: standard practice`; repo facts (paths, URLs, users, expected values, test IDs) never come from general knowledge. |
| **0.H** | **Tokens logged by hooks**         | Do not print a token table after each command. `/qa report` shows the totals. Never invent numbers.                                                                                                                                                                                                                               |

### Terminal scripts — offer first

Applies to `/check`, `/ship`, `/setup`, `/qa affected`, `/qa cd`, `/qa report`, `/qa triage`, `/qa impact`, `/qa rerun`, `/qa preflight`, `/qa history`, `/qa locators`, `/qa coverage`, `/help`, and run-only test prompts (`/generate-ui-tests run`, etc.).

1. Bare command is **blocked** by the hook — no model (no history tax). Hook shows the terminal script.
2. `yes` runs the script in the hook (still no model). Pass → stop. Fail → print output and stop.
3. Agent starts only on `address` after a failure, then preview → stop before edits.
4. `done` (pasted output) does not start the model.
5. `/qa triage`, `/qa impact`, `/qa preflight`, `/qa history`, `/qa locators` and `/qa coverage` only read, so the hook runs them at once — no `yes` needed. `/qa rerun` runs tests, so bare = preview and `yes` runs.
6. Exact plain phrases ("check my changes", "ship it", "raise the PR", "run affected tests", "qa report") act like the bare command — no model, nothing runs until `<command> yes`. The list is `PLAIN_PHRASES` in `<ai-kit>/hooks/token-usage-before-prompt.mjs`; any other wording goes to the model.

### Tokens

The hooks log every turn to `.cursor/token-usage/log.jsonl`. Do not print a Benchmark table. For totals run `/qa report`, or `node <ai-kit>/hooks/token-usage-summarize.mjs` in the terminal.

Prefer a **fresh chat** after `docs/reports/<TICKET>-test-scope.md` is saved — long threads re-send history every turn.

---

### Agent mode (`/qa`)

| Rule                 | What it means                                                                                                                                                         |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| One context per step | In Claude Code each step is a sub-agent from `~/.claude/agents/` (installed by the kit). Elsewhere, offer a new chat at each stop; the hand-off files carry the state |
| Short returns        | A sub-agent returns ≤ 10 lines. Its full work stays in `docs/reports/<TICKET>-*.md`                                                                                   |
| Same step rules      | Agents follow the step command files and this file. Nothing is copied                                                                                                 |
| Who writes           | Testers write test files only. `test-fixer` edits tests, page objects, fixtures and data only. Nobody edits `AGENTS.md`                                               |
| Stops                | Scope + cases · combined test preview · report sign-off. No answer = wait                                                                                             |
| Loops                | ≤ 2 fix attempts after a failure, then stop and show it                                                                                                               |

## Rules (read before you write, fix or review a test)

Which rules apply is decided at run time, in this order:

1. The nearest `AGENTS.md` in the repo (and any package `AGENTS.md` closer to the files) — it wins.
2. Otherwise the global your project rules: `<ai-kit>/rules/core.md` always, plus `ui.md` when the repo is UI automation (`pages/`, `playwright.config.*`, `locators/`) or `api.md` when it is API testing (`src/modules`, `src/schemas`, `framework-tests`). Both fit → read both. Neither fits → core only.

Cite the rule file you used in the preview. A rule that conflicts with the repo's `AGENTS.md` loses to it. `<base>` below means the PR base branch: `prBase` in the repo's `.ai-kit.json`, else the remote's default branch.

---

## Hard gates (every command)

Also summarized in root `AGENTS.md`. This file is the full shared policy.

1. **Analyze this repo first** — `package.json`, folders, `AGENTS.md`. Do not assume another stack.
2. **Do not invent** files, tools, tests, configs, runners, or commands not in this repo.
3. **Do not answer N/A** until you searched and can cite a path or `package.json`.
4. **Do not recommend extra slash commands** unless they apply to this repo **and** this task.
5. If nothing relevant: what you checked + ask — no placeholders.
6. **Test commands do not change production code.** Keep failing new tests; developers own the product fix.
7. **Preview → stop → yes → then apply.** Slash command ≠ permission to edit.

```
## Preview — stopping until you say yes

**Will apply / push / create**
| Item (path or action) | Why |

**Will ignore / skip / leave local**
| Item (path or action) | Why |

Change this list now. After **yes**, I do only the “Will apply” rows.
Reply: yes · edit … · skip · stop
```

**Reply words (all commands):** `yes` · `yes all` (`/qa` scope stop) · `skip` · `edit <what>` · `retry` (rerun the last failed script, no model) · `address` · `stop` (`continue` resumes). End every stop with one `Reply:` line listing only the words that apply.

Chat-only turns (`/verify-code`, `/qa report`) still **stop** after output. The next turn that would edit needs this Preview first.

8. **Git** — no commit / push / PR until the user asked. `/ship` never merges `origin/<base>` or the PR.
9. **Push vs PR** — `/ship`: analyze paths, refuse unasked `.md`/kit/reports/secrets, then fetch + `pull --ff-only` + `git push` (no `--force`), then open the PR (feature → `<base>`). Stop on conflicts.
10. **Installs** — no `--force` on the kit installer and no `npx skills -y` unless asked. The kit never overwrites a repo's `AGENTS.md`.
11. **Answer yourself first; ask only when you must.** A pasted headline and description is the ticket: do not call Jira. A key or URL alone: fetch that issue (Jira — your project, coming soon); if the description is empty, read Steps to Reproduce and the comments once. Search this repo and open only the matching source lines. Must-ask (behaviour / API / data / permissions / security) → one plain question, then stop. Assumptions alone can still be **Status: Ready**.
12. **Smallest acceptable change** — IN SCOPE in this repo only. No drive-by refactors or duplicate helpers.
13. **Context** — follow root + folder `AGENTS.md`. Do not edit context unless `/update-context` or the user said yes to a lasting rule.
14. **Linked pages** — open a linked page only when the ticket needs it; contradict → stop and ask.
15. **Crisp output** — only the required template. One next step when finished.
16. **One next command** when finished — `Next: /<command>` + 3–8 words why. Not finished (approval / Ready: No / failed gate) → say what you need, not a command.

### Next-step chain (suggest one)

| After                                   | Next                                                          | Skip when                                               |
| --------------------------------------- | ------------------------------------------------------------- | ------------------------------------------------------- |
| `/qa` tests written                     | `/check`                                                      | —                                                       |
| `/check`                                | `/ship`                                                       | Critical → fix, then `/check` again                     |
| `/qa`                                   | `/qa report yes`                                              | —                                                       |
| `/generate-ui-tests`                    | `/check`                                                      | Run one only when asked                                 |
| `/generate-api-tests`                   | `/check`                                                      | Run one only when asked                                 |
| `/generate-regression`                  | `/check`                                                      | Run one only when asked                                 |
| `/check` **fail** (or a test run fails) | `/check address`, or that test command's `address`            | User already knows the fix and will edit directly       |
| address fix applied                     | Re-run the original script (`/check yes` or the test command) | —                                                       |
| `/check` **pass** (or waived)           | `/verify-code`                                                | —                                                       |
| `/verify-code`                          | `/qa report`                                                  | —                                                       |
| `/qa report`                            | `/ship`                                                       | —                                                       |
| `/ship`                                 | (none — PR is open)                                           | Reviewer comments: `/ship comments` → `/address-review` |
| `/update-context`                       | the command they were running                                 | —                                                       |
| Kit out of date on this machine         | `git pull` in the kit repo, then `node install.mjs --update`  | —                                                       |
| Lost / need overview                    | `/help` (read-only, no gate, no follow-up)                    | —                                                       |

**Analysis-only (chat is the output — still no product code):** `/verify-code`, `/qa report` (write `docs/reports/` only if the user asks to save). `/qa <KEY>` writes `docs/reports/<TICKET>-test-scope.md`. `/check` runs scripts and reports — still **no product file edits**.

**Paste is one reply:** `/qa <KEY>` with a pasted headline and description does not call Jira. A key or URL alone fetches the issue first.

### Quick wrong / right

| Wrong                                                              | Right                                      |
| ------------------------------------------------------------------ | ------------------------------------------ |
| Invent Playwright / Prettier / Sonar / tools not in `package.json` | Cite the manifest; stop and ask if missing |
| Edit or push in the same turn as Preview                           | Preview tables → stop → wait for yes       |
| Patch production so a new test passes                              | Keep the failing test; report it           |
| N/A before searching                                               | Cite path or `package.json`                |
| Failed gate → `/verify-code` or silent continue                    | Stop; fix after yes, or explicit waive     |
| Several “you could also run…” commands                             | One `Next: /<command>` when finished       |
| `/ship` merges base or the PR                                      | Open PR only; never merges base            |

Full cases: [`docs/examples/good-vs-bad.md`](examples/good-vs-bad.md).

### `/ship` (no merge of <base>)

1. Analyze: `git status`, `git diff --name-only <base>...HEAD`, `git log origin/<base>..HEAD`.
2. Do not push unasked `.md`, kit, reports, coverage, secrets, or mixed kit+ticket.
3. Branch is not `<base>`. Preview Will commit / Will leave out / PR title → stop until yes.
4. `git fetch origin` → `git pull --ff-only` if the remote branch exists (stop on failure) → `git push -u origin HEAD` (no `--force`). Never `git merge origin/<base>`.
5. Open the PR from `origin` (GitHub). An open PR is left as it is.

---

## Slash command discipline (hard gate)

Applies to **every** `/command`. Freehand chat is unaffected.

**Rule 1 — Load the command file, or stop.** The kit installs each command once per machine: <name>.md in the `commands` folder of `~/.claude` (Claude Code) or `~/.cursor` (Cursor), or `<repo>/.github/prompts/<name>.prompt.md` (Copilot, per repo). If none exist → do **not** answer freehand:

```
Cannot run /<name> — the command file is missing on this machine.
Fix: git pull in the kit repo, then node install.mjs --update
Then re-run: /<name> <original args>
```

**Rule 2 — Follow the file exactly.** No skipping turns or inventing an “improved” flow.

**Rule 3 — Missing rules → say so.** If the repo has no `AGENTS.md`, use the global rules (see _Rules_ above) and mark each assumption. Do not fill gaps silently.

**Rule 4 — Target repo is explicit or current.** `/command <repo-path>` → that path; else the current working folder. Never guess a sibling.

**Rule 5 — The kit lives in `~/.ai-kit`.** Scripts, hooks, docs and rules are called by their installed path (`<ai-kit>/…`, rendered at install time). Never copy kit files into a repo and never hardcode another location.


