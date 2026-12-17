# Run history

Records the result of every TC in a test run, so the AI kit dashboard (**QA & testing → Run history**) can show trends, a TC × run grid, flaky TCs, reruns and the RCA sheet columns. Nothing goes to Google or a shared store, and nothing is committed: run files stay on this machine. Only the opt-in AI buttons on the dashboard send something out: the error lines and TC titles they ask Claude Code about (see [Fail category](#fail-category)).

The recorder is part of the AI kit (`recorder/` in the kit, installed to `~/.ai-kit/recorder/`). **Nothing of it is in the test repo**, and the test framework is not changed (see [How it hooks in](#files)). Commands below are run in the test repo (kc-app-testing; its root or any folder in it, the nearest folder up with a `package.json` counts); `$HOME/.ai-kit/recorder` is the installed kit (works in PowerShell and Git Bash; from a kit clone use its `recorder` folder instead).

**The run-history folder.** Each test repo has one, outside the repo: `~/.ai-kit/run-history/repos/<repo folder name>/`. It holds `run-history.config.json` (TC ID pattern, modules, sheet layout, the dashboard's commands), this recorder's `.env`, and `.local/` (run files, state, lock, live counts, clean-up results). `.local/…` below always means that folder. The dashboard finds the same folder; **Run history → Change folder…** on the dashboard picks another one for both (or `KCT_HISTORY_HOME`, which the dashboard reads too when it is set where the dashboard starts).

The one change the recorder needs in the test repo is a generic hook in `scripts/run-parallel.mts`, for parallel runs only: it adds the reporters named in `KCT_EXTRA_REPORTERS` to every shard, starts no phase once a stop is asked (`KCT_STOP_FILE`), and writes the phase plan for the live counts (`KCT_PROGRESS_DIR`). Without it parallel runs are still recorded, without live counts and with Stop only at the end.

## Set up (once per repo and machine)

1. From the test repo's root: `node $HOME/.ai-kit/recorder/record.mjs --setup`. It creates the run-history folder with the kit's config for this repo (`recorder/configs/<package name>.json`, here `kc-app-testing`; another one with `--config <name>`), a `.env` from `.env.example`, and one line `/.run-history.config.ts` in the clone's own `.git/info/exclude` (local, never committed). Run it again after a kit update to refresh the config (a config changed by hand is kept as `run-history.config.json.bak`; `.env` and the run files are never touched).
   - Coming from the old in-repo recorder (`tools/run-history/`): add `--from tools/run-history` to copy its `.env` and run data (runs, state, clean-up history) over; the old folder is not changed, delete it yourself afterwards.
2. Check `KCT_HISTORY_ENABLED=true` in the folder's `.env`. The other keys have working defaults:

| Key                   | Default                 | What it does                                                                                                                                                                                                  |
| --------------------- | ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `KCT_HISTORY_ENABLED` | off                     | Master switch for this machine                                                                                                                                                                                |
| `KCT_HISTORY_TEAM`    | `GL`                    | Team on every row                                                                                                                                                                                             |
| `KCT_RUNNER_NAME`     | `git config user.name`  | Name shown on the dashboard                                                                                                                                                                                   |
| `KCT_HISTORY_MODULES` | `company-tenancy`       | `tests/<folder>` modules to record; `all` = every module in the config and every `tests/<folder>` with TCs (see [Modules](#modules))                                                                          |
| `KCT_HISTORY_RETRIES` | `1`                     | Retries for recorded runs (see [Retries](#retries-and-flaky)); `0` for a quicker run                                                                                                                          |
| `KCT_HISTORY_KEEP`    | `30`                    | Full runs kept per module (partial runs do not count); older ones move to `<module>/_older/`                                                                                                                  |
| `KCT_HISTORY_DIR`     | `runsDir` of the config | Override for this machine only (relative to the repo). The dashboard reads `runsDir` in `run-history.config.json`, so change the folder there (a shared folder later); `record.mjs` warns when the two differ |

The root `.env` (stage accounts) is used as usual.

## Modules

`.env.example` records `all`: every module listed under `modules` in `run-history.config.json`, and every `tests/<folder>` with a test whose title starts with a TC ID (so a new module folder is recorded, and listed on the dashboard, without any setting). Today that is every test pack of kc-main:

| Module (`tests/<folder>`) | Dashboard name        | TC IDs                | Sheet layout |
| ------------------------- | --------------------- | --------------------- | ------------ |
| `company-tenancy`         | Company & Tenancy     | `TC-CMP-001`          | default      |
| `fax-tone-send`           | Fax Tone/Send         | `FTS-001`             | default      |
| `location-localisation`   | Location/Localisation | `LOC-001`             | default      |
| `number-inventory`        | Number Inventory      | `TC-NUM-001`          | default      |
| `providers-telecom`       | Telecom Providers     | `TC-PRV-001`          | default      |
| `settings`                | Settings              | `TC-SET-001`          | default      |
| `user-access`             | User Access           | `TC-US-…`, `TC-UAC-…` | default      |

`maintenance` (clean-up sweeps) and `smoke` (one base-URL check) have no TC IDs, so there is nothing to record for them; they are not modules. `fixtures/`, `setup/` and `support/` hold no specs.

- **A test is recorded only when its title starts with its TC ID, in upper case** (`tcIdPattern`; `TC-US-192A` style suffixes count; the rerun filter is case-sensitive too, so every recorded TC can be re-run). Helpers that name TCs later in the title (`SEED … for TC-UAC-040 to 050`, `CLEANUP … left by TC-UAC-047`) are not recorded, so they cannot overwrite those TCs' results. A test without a TC ID is not recorded, nor one whose TC ID is only in its `describe` title.
- **Add a module:** add its `tests/<folder>` with tests whose titles start with TC IDs; the recorder (with `KCT_HISTORY_MODULES=all`) and the dashboard pick it up. With a list in `KCT_HISTORY_MODULES`, add the folder there for terminal runs (a dashboard run records its module anyway). Optional: `"<folder>": { "title": "…" }` under `modules` in `run-history.config.json` for a nicer name on the dashboard. The repo's own env check (`utils/env-requirements.ts` in kc-app-testing) must know the module for the step before a run that checks the `.env` names the module needs.
- **One sheet layout for every module:** the top-level `sheet` in `run-history.config.json` (the Company & Tenancy layout: header in row 1, TC ID in D, title E, sub-module C, priority G, GL result S, KC result W, fail category X, status AB; Q, R, T, V, X–AC shown). Every module's imported sheet is read with it.
- **A sheet that does not fit is highlighted** on the dashboard (red dot on **Sheet**, the reasons in the menu, a warning on top), from its content: the TC ID column must hold TC IDs, the KC result column values the status rules use, the fail category column values from `failCategories`, and the sheet must reach the last column the layout uses. Fix the file, or give that module its own layout with `modules.<folder>.sheet` (same keys), which wins over the default.
- **One module at a time is safest.** Modules share stage personas; a new login ends another run's sessions. A full multi-module run goes through `--parallel` (run-parallel.mts gives each shard its own accounts).
- **Re-run from a terminal** with more than one module recorded needs `--module`: `--failed --module user-access`. The dashboard's Re-run buttons pass it.

## Record a run

Run from the kc-app-testing root. Only these commands record; `npm test`, `npm run test:company`, `npm run test:parallel` and IDE runs never do.

```
node $HOME/.ai-kit/recorder/record.mjs tests/company-tenancy                          # full module
node $HOME/.ai-kit/recorder/record.mjs tests/company-tenancy --label "after FE 14403" # with a label
node $HOME/.ai-kit/recorder/record.mjs tests/company-tenancy --grep TC-CMP-045        # one TC
node $HOME/.ai-kit/recorder/record.mjs --parallel --modules company-tenancy           # parallel (run-parallel.mts)
node $HOME/.ai-kit/recorder/record.mjs --parallel --modules all --accounts 4          # every pack in parallel
node $HOME/.ai-kit/recorder/record.mjs --failed                                       # re-run the failures
node $HOME/.ai-kit/recorder/record.mjs --failed --module location-localisation --parallel # re-run them in parallel
node $HOME/.ai-kit/recorder/record.mjs --flush                                        # move pending files
node $HOME/.ai-kit/recorder/record.mjs --stop                                         # stop the running run after its current tests
node $HOME/.ai-kit/recorder/record.mjs --clear-auth                                   # remove the saved logins (runCommand.authFiles)
```

Any other argument goes to Playwright (or to `run-parallel.mts` with `--parallel`). Each recorded run ends with one line, e.g. `Run history: recorded 112 TCs (88 pass, 20 fail, 2 flaky, 2 skipped) → 20261210-203015_GL_test-user_a3f9.csv`.

**Full and partial runs.** A run of a whole module (`tests/<module>`, or every module) is **full**. A run of part of it is **partial** (`run_scope=partial`, ending with `, partial run`): `--grep`, `--grep-invert`, `--last-failed`, `--only-changed`, `-x` / `--max-failures`, `--shard`, a spec file or `file:line`, a name filter, `STLC_ONE_CASE` / `STLC_CASE_GREP` / `PW_GREP` / `PW_GREP_INVERT` in the root `.env` (with `--parallel` only `PW_GREP` / `PW_GREP_INVERT`, as `run-parallel` clears `STLC_*` for its shards), or a run stopped with Ctrl+C or the global timeout. `--project` makes a run partial only when a recorded module also has tests in a project that was not chosen: `record.mjs` then lists the tests (`playwright test --list`, no browser, a few seconds). company-tenancy and settings run in `chromium-admin` only, so `--project=chromium-admin` keeps them full; the other five modules have tests in both projects. A partial run:

- updates the saved failures of the last full run instead of replacing them (what it fixed closes, what it broke is added), so the next `--failed` still covers the rest;
- is not the dashboard's latest run, a trend point or a grid column (it is listed under **Runs** as _partial_), but its results are still the newest result of their TCs;
- on the dashboard, counts for the full run before it like a rerun (up to the next full run): a failure of that run it fixed is closed in the run's final result and left out of **Re-run**, and the run detail lists it under **Later partial runs**. A TC it broke shows as that TC's newest result, not as a new failure of the full run;
- does not use up `KCT_HISTORY_KEEP`.

**One recorded run at a time.** `record.mjs` holds `.local/run.lock` while it runs; a second `record.mjs` in this repo stops with a message, and the dashboard does not start a rerun. A lock whose process is gone (a closed terminal) is replaced on the next run; **Stop** on the dashboard removes the lock of the run it ended. If a run is refused although none is going on, delete `.local/run.lock`. Plain `npm test` runs do not take the lock, so do not start one while a recorded run is going on.

**Stop a run after its current tests.** `record.mjs --stop` (from another terminal) or **Stop after current tests** on the AI kit dashboard writes `.local/stop`. The TCs running at that moment finish, retries included, and keep their real result; then Playwright stops the way Ctrl+C stops it (a TC that started while it waited, or had just started, is interrupted and its clean-up runs; Playwright keeps starting TCs until then) and `run-parallel` starts no further phase (`stop asked: phase … not started`). The results so far are recorded as a partial run (`run_status=interrupted`), ending with `stopped on request`. Use it for runs Ctrl+C cannot reach, such as a run started in the background on Windows. It waits for the slowest running TC (up to its test timeout); ending the processes instead records nothing and skips the tests' clean-up. Only `record.mjs` switches it on (`KCT_STOP_FILE`, read by `stop-watcher.cjs`): `npm test`, `npm run test:parallel` and CI runs are unchanged, and a stop file older than the run never stops it.

**Run a module from the dashboard.** **Run module** on the Run history screen starts `record.mjs` for a module as a dashboard job, from `runCommand` in `run-history.config.json`: single runner (`record.mjs tests/<module>` with `--label`, `--grep`, `--grep-invert`, `--project`, `--headed`) or parallel (`record.mjs --parallel --modules <module>` with `--label`, `--accounts`, `--no-sweep`). It can set non-secret names from `.env.example` for that run only (passwords, tokens, MFA answers, emails, logins, user IDs and reset links are never offered; `.env` is not changed), run `env:check --module <module> --strict` first (`before`), remove the saved logins first (`record.mjs --clear-auth`: the git-ignored files of `runCommand.authFiles`, e.g. `auth/*.json`; refused while a recorded run holds the lock), set the retries for that run (`KCT_HISTORY_RETRIES`, 0 to 3), re-run what still fails up to 3 times (`rerunCommand`), and keep the run's Allure results (`KCT_ALLURE=1`, `allure-results`) with its HTML report. **Stop after current tests** there runs `record.mjs --stop` (`runCommand.stop`). One recorded run at a time (the lock above), and the host check below.

**Clean up leftover test data.** `sweep.mjs` runs the repo's own sweepers (`tests/maintenance/sweep-<module>.spec.ts`, see `utils/cleanup/README.md`) for the modules asked: `node $HOME/.ai-kit/recorder/sweep.mjs --modules user-access,company-tenancy --dry-run` lists what would be removed; without `--dry-run` it removes it. `--min-age <hours>` (1 to 720, default `QA_SWEEP_MIN_AGE_HOURS` or 6) and `--account <slot>` (default 1: signs in with the slot's website and admin accounts of `.env` under the slot 1 names, as `run-parallel` does for a shard, so it cleans what runs with that account left behind). The engine's rules stay: only records with the runtime tag older than the age limit, never a record with no readable time, ids and names only in the log. It takes the recorded-run lock (signing in ends the account's other sessions), and from the dashboard it refuses a base URL host that does not look like a test environment. What it found or removed goes to `.local/sweep/last.json`, removals also to `.local/sweep/history.json`; `--list` prints the modules with a sweeper, the kinds each cleans and the complete account slots (numbers only). The AI kit dashboard runs it from **Run history → Clean up** (`cleanCommand` in `run-history.config.json`): always a dry run first, then removal on a second click.

**Live counts.** While a recorded run goes on, `progress.cjs` (a reporter, like `stop-watcher.cjs`) keeps `.local/progress/<name>.json` for each Playwright process: how many TCs it has, how many finished and how (a TC counts once, with its final result), and the TCs running now. `run-parallel` names each phase (`shard1-admin`, `shard1-web`, `shard3-mixed`) and writes `.local/progress/plan.json` (shards, phases and their test counts). The dashboard shows them in a card above the tabs while its run is going. Counts and titles only, no error text. Only `record.mjs` switches it on (`KCT_PROGRESS_DIR`) and clears the folder when a run starts; `npm test`, `npm run test:parallel` and CI runs write nothing.

**Switch off for a while:** `KCT_HISTORY_ENABLED=false`. `record.mjs` then runs the tests without recording. To leave one run out of the dashboard after the fact, untick **Include** on that run in the dashboard (the file stays).

## Re-run failed cases

`--failed` re-runs the TCs that **failed** in the last recorded run of the module (from `.local/state.json`), not Playwright's `--last-failed` (that one reads the last run of any kind, including debug runs).

- The rerun is its own file, linked to the original run (`run_type=rerun`, `parent_run_id`, `rerun_no`).
- `--failed` again re-runs only what is **still** failing, under the same original run.
- `--of <run_id>` re-runs what is still failing in an older run (its failures, minus what its earlier reruns fixed). The saved failures of the latest run stay as they are. `--module <name>` picks the module when more than one is recorded.
- **A TC skipped in a rerun is not fixed** (a serial group stopped early, a conditional skip): it stays open for the next `--failed`, and the dashboard keeps its earlier failure.
- `--exact` (with `--of` and `--only`) re-runs exactly the TCs `--only` names, from everything that failed in that run or its reruns, even when a later rerun fixed them. The dashboard uses it, so what it runs is what it shows as still failing, whatever its **Include** choices.
- **On the dashboard**, the top bar, each run, each error group and a failing TC have a **Re-run** button. It asks first, then runs the `some` command from `rerunCommand` in `run-history.config.json` with the TCs the screen shows as still failing, as a dashboard job (live output, Stop), e.g. `node $HOME/.ai-kit/recorder/record.mjs --failed --module company-tenancy --of <run> --only "^(TC-CMP-071|TC-CMP-078)$" --exact`. One recorded run at a time (the lock above); the screen loads the result when it ends. **Copy command** next to it gives the same command for a terminal.
- **Host check:** a run or rerun started from the dashboard (`AI_KIT_DASHBOARD=1`) goes to the base URL the repo holds now, or the one set for that run, so `record.mjs` checks that host itself (through `utils/env.ts`) before anything runs and refuses one that does not look like a test environment (same rule as `/qa rerun`), and refuses to run unrecorded (`KCT_HISTORY_ENABLED` off); `rerunChecksHost: true` in the config tells the dashboard so. A run started from a terminal is not checked.
- **Stop** on the dashboard ends the rerun at once: nothing is recorded, and the tests' own clean-up (`finally`, `afterEach`) does not run, so records they created can stay on stage. Run the module's sweep (`tests/maintenance/sweep-<module>.spec.ts`, where there is one) afterwards. The temporary `/.run-history.config.ts` can stay in the repo root (in `.git/info/exclude`); the next recorded run replaces and removes it.
- On the dashboard the newest result wins, TCs that failed and then passed show **Passed on rerun**, and the original run shows its first-run and final pass rate.
- `--parallel` re-runs the failures through `run-parallel.mts` (its shards use their own accounts; `--accounts <n>` passes through). The failed TCs go to it as `--grep`; the merged results are recorded as the rerun, as with one process.
- `--only <pattern>` re-runs only the failures whose TC ID matches, e.g. `--failed --only "^TC-CMP-07"`. The failures not re-run stay listed for the next `--failed`. (Playwright's `--grep` would replace the failure filter, so use `--only`.)

## Fail category

Every failed TC of a run can carry a **fail category**: Product defect, Account gap, Environment issue, Automation limitation, Test data limitation, Script failure (Fix needed), Session limit (re-run), Precondition, Timeout. The list is `failCategories` in `run-history.config.json`, with the same wording as the RCA sheet (add _Session limit (re-run)_, _Precondition_ and _Timeout_ to the sheet's RCA Type list too).

- **Set on the dashboard:** per TC and run in the TC detail, or for a whole error group at once under _Needs attention → Errors in the latest run_.
- **Suggested** from the error the test throws (`failCategorySuggest` in the config): `[Product…]` → Product defect; `[Account gap]`, `[Security Error]` → Account gap; `[Data gap]`, `[Test data]` → Test data limitation; `[Environment gap]` → Environment issue; `[Precondition]` → Precondition; a lost session (`Admin session lost …`, `bounced to website /login`, `admin session not established`, `logged out`, `session expired`) → Session limit (re-run), for parallel shards that log each other out. That pattern skips failed `expect(...)` checks and the "Session Interrupted" / "Session Terminated" dialogs the company session tests (TC-CMP-074 to 077) expect. A session lost in the middle of a step often shows only as a locator timeout, which no pattern can tell apart from a slow page (the run file keeps the first line of the error). Any other timeout (`TimeoutError`, `Timeout …ms exceeded`, `Test timeout of …ms exceeded`) → Timeout, listed last so a tagged error keeps its own category; a person moves it to Product defect or Script failure once the cause is known. Other failures (assertions, locator errors) wait for a person.
- **AI suggestion (opt-in):** _Suggest categories_ on the dashboard asks Claude Code (read-only, after asking first, uses tokens) for the error groups that have no category at all. Its answer is kept on that machine only (the kit home, not next to the run files) and shows with an **AI** tag. A person's choice and the patterns above always come first. **Triage with AI** on an error group asks for the likely cause and the evidence; nothing is saved.
- **Carried** to the TC's next failure when the error is the same (numbers ignored). Suggested, AI and carried values show in italics with a `?` until someone confirms them.
- **Stored next to the run files** in `.local/runs/<module>/categories.json` (in the run-history folder, outside the repo); the run files themselves are never changed.
- **Status rule:** a TC whose latest result is Fail with category _Script failure (Fix needed)_ gets the computed status **Fix needed** (`glCategory` rule in `match`).
- **Copy fail category** on the dashboard copies the category of every sheet row in sheet order, to paste into a sheet column.

## RCA sheet

The dashboard downloads the RCA sheet of a run (download icon in **Runs**, or **RCA sheet** in the run detail) in the team's layout, the same as the files in `RCA-Docs-CSV`: the failed cases per RCA type with who is responsible, total failed, passed and executed, then one row per TC still failing after the run's reruns (TC ID, module / feature = the sheet's submodule and the TC title without its leading TC ID, RCA type, responsible, the fail category as the RCA, the error as the details). CSV with CRLF line ends, no BOM. Which fail category counts for which RCA type is `rcaSheet` in `run-history.config.json`:

| RCA type             | Fail categories                                     |
| -------------------- | --------------------------------------------------- |
| Dev to Fix           | Product defect                                      |
| Test Data Dependency | Account gap, Test data limitation                   |
| Manual Run           | Automation limitation                               |
| Environment          | Environment issue                                   |
| Automation Script    | Script failure (Fix needed), Session limit (re-run) |

Failures without a category are counted as **Not categorised** (QA GL to review). The written RCA and KC comment of the existing sheets are not in the run files, so the details column holds the error; edit the downloaded file as usual.

## Retries and flaky

Recorded runs use `--retries=1` (command line only; `playwright.config.ts` is unchanged). A failing TC then runs twice, which doubles the time of a run with many failures (the first Company run took 2 h 26 min with 90 failures) and runs a test that changes stage data a second time. Set `KCT_HISTORY_RETRIES=0` for a quicker run when flaky detection is not needed. A TC that fails and then passes on the retry is recorded as **Flaky**, never as Pass, and is listed under _Needs attention_. This follows the repo rule not to use retries to hide flaky tests: the retry is there to **detect** flakiness, not to turn it green.

`test.fail()` cases are recorded with their real result (`Fail` when they fail).

## Column S of the RCA sheet

The Google sheet cannot read local files. On the dashboard, **Copy for Column S** copies the latest result of every TC in the row order of the imported sheet: paste it at `S2`. Re-import the sheet first if it was sorted or rows were added.

AB formula with the Flaky, Skipped and pending rules (row 2). The dashboard's computed AB uses the same rules from `run-history.config.json`, plus one the sheet cannot follow, because the sheet has no column for GL's own fail category: a TC whose latest result is Fail with GL category _Script failure (Fix needed)_ shows **Fix needed** on the dashboard, before the KC rules. The dashboard flags a sheet AB as different only against the rules the formula has, so that rule never marks a row as different.

```
=IFS(
  S2="",                                                    "Execution pending from GL team",
  W2="",                                                    "Execution pending from KC team",
  AND(S2="Pass", W2="PASSED"),                              "Pass Matched",
  OR(S2="Flaky", W2="FLAKY"),                               "Flaky - re-run",
  OR(S2="Skipped", W2="SKIPPED"),                           "Not executed",
  AND(W2="FAILED", TRIM(X2)="Script failure (Fix needed)"), "Fix needed",
  AND(S2="Pass", W2="FAILED"),                              "Need attention",
  AND(S2="Fail", W2="PASSED"),                              "Need attention",
  AND(S2="Fail", W2="FAILED"),                              "Fail Matched",
  TRUE,                                                     "Need attention")
```

## Files

| File                  | What                                                                                                                                                                                   |
| --------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `record.mjs`          | Launcher: switch, run ID, retries, `--failed`, `--parallel`, 30-run limit                                                                                                              |
| `reporter.cjs`        | Playwright reporter that writes the run file (only when `record.mjs` runs)                                                                                                             |
| `stop-watcher.cjs`    | Stop after current tests (`--stop`); off unless `record.mjs` runs                                                                                                                      |
| `lib.cjs`             | TC ID, status mapping, error masking, CSV                                                                                                                                              |
| `progress.cjs`        | Live TC counts per Playwright process; off unless `record.mjs` runs                                                                                                                    |
| `sweep.mjs`           | Clean up leftover test data with the repo's sweepers                                                                                                                                   |
| `configs/<name>.json` | The config template per test repo (`--setup` copies it to the run-history folder): TC ID pattern, modules, sheet columns and AB rules, commands                                        |
| `.env.example`        | The recorder's settings (`--setup` copies it to the run-history folder)                                                                                                                |
| `RUN-FILE-FORMAT.md`  | The file format the dashboard reads                                                                                                                                                    |
| `selftest/`           | Checks, in the kit: `node --test tests/recorder.test.mjs`; the ones that run Playwright need `KCT_REPO_ROOT=<kc-app-testing>` (they run in a temp stand-in repo, no browser, no stage) |

In the run-history folder: `run-history.config.json`, `.env` and `.local/` (run files, pending files, state, lock, live counts, clean-up results).

**How it hooks in:** `record.mjs` writes a temporary `/.run-history.config.ts` in the repo root (kept out of git by `.git/info/exclude`; the normal config plus the kit's reporters by full path and Playwright's JSON report at `test-results/results.json`, which the AI kit's `/qa triage` reads), runs Playwright with it and deletes it. Parallel runs do not write `test-results/results.json`; `/qa triage` reads only single-process recorded runs. Parallel runs get the stop and live-count reporters through `KCT_EXTRA_REPORTERS` (the hook in `run-parallel.mts`) and are recorded afterwards from the merged results `run-parallel.mts` leaves in `.parallel-run/all-blobs`, only when those files were written by this run (a run that stops early never records an earlier run's results). Merged results do not carry the base URL, so `record.mjs` reads its host name once through `utils/env.ts` for the `env` column.

**What a row holds:** TC ID, title, status, attempts, duration, the first line of the error with emails and secrets masked (locators, env names and URLs are kept), and the run's date, label, scope (full or partial), branch, commit, runner and machine (the dashboard does not show the machine). No screenshots, traces or request bodies.

## Removing it

1. Delete the repo's run-history folder (`~/.ai-kit/run-history/repos/<repo>/`).
2. Delete the `/.run-history.config.ts` line from the clone's `.git/info/exclude`.

In the repo, only the generic hook in `scripts/run-parallel.mts` names these settings; it does nothing while they are unset.
