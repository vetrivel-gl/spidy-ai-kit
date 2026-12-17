# Guardrails

The ai-kit installs a guardrail hook in Claude Code. It checks every shell command, file read or edit, and web fetch the agent makes, **before** the agent runs it. It blocks unsafe actions, asks you about risky ones, and keeps a log of both. It never approves anything, so it cannot skip one of your normal permission prompts.

It runs locally in under a second, with no network and no AI model: `~/.ai-kit/hooks/guardrails.mjs`.

## Rules

| Id  | Level       | What it stops                                                                                                                                                                                                                                                                                                                          | What to do instead                                                                                                        |
| --- | ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| M1  | **block**   | Pushing to `master`, `main` or `develop`, force-pushing (`-f`, `--force-with-lease`, `+branch`), deleting a remote branch, `git push --all` / `--mirror`                                                                                                                                                                               | Push a feature branch and open a PR (`/ship`)                                                                             |
| M2  | **block**   | Skipping git hooks: `--no-verify`, `git commit -n`, `core.hooksPath=…`, `HUSKY=0`, `SKIP_REVIEW_HOOK=1`                                                                                                                                                                                                                                | Fix what the hook reports                                                                                                 |
| M3  | **block**   | Reading secrets into the chat: `.env*` (not `.env.example`), `auth/*.json`, `.auth/*.json`, storage-state files, `~/.ssh`, `~/.aws`, `*.pem` and other keys, `credentials.json`. Writing one of them **asks**.                                                                                                                         | `/doctor` shows env variable **names**; values stay local. Loading through dotenv / `--env-file` / `storageState` is fine |
| M4  | **block**   | Staging or committing a secret file, or a commit that adds a token, key or `process.env.X \|\| '<secret>'` fallback. A plain `password = '…'` literal **asks**, because it may be negative-test data                                                                                                                                   | Read the value from the environment and throw if it is missing                                                            |
| M5  | **block**   | Test runs, `curl` / `Invoke-RestMethod` / `newman` / `k6` calls, or web fetches against production. Production means a `*.default.net` / `*.default.com` host without a stage/test/qa/dev marker, or `ENVIRONMENT=production`. A test run also checks the repo's `baseURL` / `.env` host                                               | Use `stage.default.net` / `stageapi.default.net`                                                                          |
| M6  | **block**   | The read-only review agent (`pr-reviewer`) changing anything: git writes, `gh pr comment/review/merge`, `gh api` writes, `npm install`, `--fix` / `--write`, editing files outside the reports folder and the temp folder                                                                                                              | Reviews report only; the author fixes (`/address-review` after your yes)                                                  |
| M7  | log + ask   | Every block and every question goes to `~/.ai-kit/guardrails-audit.jsonl` (secrets redacted). Changing the guardrail settings, `~/.claude/settings.json` or `~/.cursor/hooks.json`, or running `install.mjs --no-guardrails` / `--uninstall` from the agent **asks**                                                                   | —                                                                                                                         |
| M8  | deny        | Runs started from the dashboard never commit, push, merge, rebase, tag or post to GitHub (`gh pr comment / review / merge`, `gh api` writes, `post-review-comments.mjs` without `--dry-run`). A run where you did not tick _Let Claude edit files_ also changes no files outside the reports folder (and the kit, for `/update-rules`) | Check the result, then do it yourself in a terminal                                                                       |
| U1… | deny or ask | **Your own rules**: `customRules` in `~/.ai-kit/guardrails.json` (or Dashboard → Health → Guardrails → _Your own guardrails_): a regular expression on a shell command or a file path (reads, writes or both). They only add blocks or questions; a kit update keeps them                                                              | Your own text                                                                                                             |
| R1  | ask         | Any other `git push`, `git reset --hard`, `git clean -f`, `git branch -D`, recursive deletes (`rm -r`, `Remove-Item -Recurse`, `rmdir /s`), `gh pr merge`. Deleting `node_modules`, `test-results`, `playwright-report` and the temp folder does not ask                                                                               | Confirm, or pick a safer command                                                                                          |
| R2  | ask         | Committing test evidence (videos, traces, `test-results/`, `playwright-report/`, result JSON, JUnit XML), or a fixture of more than 500 added lines                                                                                                                                                                                    | Keep a 20–50 line stub in `fixtures/`                                                                                     |
| T1  | block       | Reading a whole file of more than 1500 lines (Read without a line range, `cat`, `type`, `Get-Content`)                                                                                                                                                                                                                                 | Grep, then Read with offset/limit — see [token-optimizer.md](token-optimizer.md)                                          |
| T2  | block       | Reading a whole lockfile, generated / vendored output, or a raw review file (`*-scan.json`, `*-scan.diff`)                                                                                                                                                                                                                             | Grep it; read the review brief `<scan>-brief.md`                                                                          |
| T3  | block       | `gh pr diff` printing the whole PR diff into the chat                                                                                                                                                                                                                                                                                  | The review brief, `--name-only`, or `review-slices.mjs --show`                                                            |

The checks look inside `bash -c "…"`, `cmd /c`, `powershell -Command`, `$( … )` and chained commands (`&&`, `;`, `|`). Heredoc and here-string bodies, such as commit messages or JSON written to a file, are treated as data and not checked.

## Install, check, remove

```powershell
node C:/default/ai-kit-default/install.mjs --tool claude     # guardrails are on by default
/doctor                                                         # "Guardrails  PASS  on (Claude Code)"
node ~/.ai-kit/hooks/guardrails.mjs --check "git push origin main"   # try a command: prints deny / ask / none
node C:/default/ai-kit-default/install.mjs --no-guardrails   # install without them (removes the hook)
node C:/default/ai-kit-default/install.mjs --uninstall       # removes the kit and the hook
```

- The installer adds one `PreToolUse` entry to `~/.claude/settings.json`. Your other settings are not changed. The first change saves a copy as `settings.json.ai-kit-backup`. If the file is not valid JSON, the installer leaves it alone and says so.
- Restart Claude Code after installing so the hook loads.
- **Cursor** (opt-in): `--guardrails-cursor` adds the hook to `~/.cursor/hooks.json` (`beforeShellExecution`, `beforeReadFile`). Cursor's hook format has not been verified against Cursor's documentation yet, so check that the first block works. Cursor has no before-edit event, so M6 file edits are not covered there.

## Settings

The defaults are in `~/.ai-kit/hooks/guardrails.default.json`. To change them, create `~/.ai-kit/guardrails.json`. It survives `--update`.

```json
{
  "protectedBranches": ["master", "main", "develop", "release"],
  "nonProductionHosts": ["stage.default.net", "stageapi.default.net", "qa2.default.net"],
  "rules": { "R1": "ask", "R2": "off" }
}
```

- The level of each rule is `deny`, `ask` or `off`. `/doctor` warns when a mandatory rule (M1–M6) is `off`.
- `KC_PROD_HOSTS` / `KC_NONPROD_HOSTS` (comma-separated lists) override the host lists for one machine.

## When it blocks something you need

1. Read the reason. It names the rule and the safer way.
2. If the action is right, a person runs it in their own terminal. The hook only checks the agent's tool calls.
3. If the rule is wrong for your team, change `~/.ai-kit/guardrails.json` and tell the kit owner, so the default can be fixed for everyone.

## Limits

These rules catch mistakes. They are not a sandbox.

- An agent can still reach a secret through a script it writes first and runs later.
- Commands the parser cannot read, such as encoded PowerShell, **ask**.
- If the hook itself fails, the tool call goes through, so a bug never locks you out. The failure is printed on stderr.
