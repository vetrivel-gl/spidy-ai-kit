# Dashboard

A local web page for the kit. It shows what the kit already writes, and its buttons run the kit's own scripts and
commands. All the review and test logic stays in the kit.

## Start it

| From                           | Command                                                                                                                                  |
| ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------- |
| Claude Code / Cursor           | `/dashboard`                                                                                                                             |
| Terminal, in the ai-kit folder | `npm run dashboard`                                                                                                                      |
| Terminal, anywhere             | `node ~/.ai-kit/dashboard/server.mjs --open`                                                                                             |
| Windows, no terminal           | double-click `~/.ai-kit/dashboard/dashboard.bat` (or `dashboard\dashboard.bat` in the ai-kit folder); a desktop shortcut to it works too |

It prints a link like `http://127.0.0.1:4477/?k=…` and opens it. Keep the window open; Ctrl+C or closing it stops it. If 4477 is taken it uses the next free port (up to 4487), unless `--port` is given.
Options: `--port <n>`, `--root <folder with your repos>`, `--reports <review-reports folder>`, `--open`.

## Restart after an update

The dashboard notices when its own files are newer than the running server and shows a red banner: close its window
(or Ctrl+C) and start it again. Until then some screens show the old behaviour.

The page also checks the server's API version on every load: the page files are read fresh, the server code only
at start, so after an update the page can be newer than the server (Browse, Pull requests and other buttons then
fail). The same red banner asks for a restart.

## Welcome and setup guide

When the dashboard opens (once per browser session) Spidy says hello; **Enter** goes to the project picker, and
**OK** to Home. Switch it off in Settings → Safety. **Setup guide** (left menu) walks through install, start, folders,
GitHub, the first review, My kit and safety, with copyable commands; it can show the welcome again or start the tour.

## Run history (QA & testing)

A screen for test runs a repo **records** itself: trends across runs, a TC × run grid, reruns, what needs attention,
and the repo's test-case sheet next to the results. Script only: no AI, no tokens, nothing in the repo is changed, except
the opt-in AI help below (asked first, one AI task at a time).

**The run-history folder** (the kit only reads it): `run-history.config.json` and one CSV per recorded run in
`<runsDir>/<module>/` (format tag `#kc-run-history,v1`, one row per TC with status Pass / Fail / Flaky / Skipped, an
`#END,<rows>` line). Reruns carry `run_type=rerun` and the `parent_run_id` of the run they re-ran. The config holds
everything project-specific: the TC ID pattern, the sheet's column letters and the ordered rules for a computed status
column. Which folder: the one picked on the screen (**Change folder…**); else `~/.ai-kit/run-history/repos/<repo>/` (or
`KCT_HISTORY_HOME` when it is set where the dashboard starts, as for the recorder) when it has a config; else `<repo>/tools/run-history` (a repo with its own recorder).
Modules: those under `modules` in the config, those with run files, and every `tests/<folder>` with a test whose title
starts with a TC ID, so a new module folder shows (and can be run with **Run module**) without any setting; a run from
the dashboard records the module it runs (`KCT_HISTORY_MODULES` set to it).

**The kit's recorder (Playwright repos such as kc-app-testing).** `recorder/` in the kit (installed to
`~/.ai-kit/recorder/`) records Playwright runs with nothing of it in the test repo: from the repo's root,
`node $HOME/.ai-kit/recorder/record.mjs --setup` once (the config from `recorder/configs/<package name>.json` and a
`.env` in `~/.ai-kit/run-history/repos/<repo>/`), then `node $HOME/.ai-kit/recorder/record.mjs tests/<module>`. Its
config names the kit's scripts as `{recorder}/record.mjs` and `{recorder}/sweep.mjs` (the only two a command may name),
and its files as `{folder}/…` (the run-history folder). Parallel runs need the repo's runner to add the reporters in
`KCT_EXTRA_REPORTERS` to its shards (kc-app-testing's `scripts/run-parallel.mts` does). Details and the format:
`recorder/README.md` and `recorder/RUN-FILE-FORMAT.md`.

**Any test framework (JUnit XML).** A repo without its own recorder writes the run files from its JUnit XML report
(Playwright, Jest, Vitest, pytest, JUnit / TestNG / RestAssured through Maven Surefire, Newman, k6 …), after each run:

```
node <ai-kit>/scripts/junit-to-run-history.mjs reports/junit.xml --module api --init      first time (starter config)
node <ai-kit>/scripts/junit-to-run-history.mjs reports/junit.xml --module api --label "nightly"
node <ai-kit>/scripts/junit-to-run-history.mjs reports/junit.xml --module-from file           module = folder under tests/
node <ai-kit>/scripts/junit-to-run-history.mjs reports/rerun.xml --module api --rerun-of <run_id>
node <ai-kit>/scripts/junit-to-run-history.mjs reports/some.xml --module api --partial         a few tests only
```

A test is recorded when its name (or, for Playwright's `describe › title`, its title) starts with a TC ID
(`tcIdPattern`), or it has a `tc_id` / `test-case` property. Failure or error → Fail, skipped → Skipped, Surefire's
`flakyFailure` or a test case repeated after a failure that then passed → Flaky. Error lines are masked like the
recorder's. `--init` writes a starter `run-history.config.json` (default TC ID pattern, the modules found, a few fail
categories, no sheet layout) and a `.gitignore` for the run files; add the sheet layout, status rules and RCA layout
when the team needs them. Options: `--env <host>`, `--runner`, `--team`, `--branch`, `--commit`, `--started`,
`--finished`, `--dry-run`, `--json`, `--repo`, `--folder`. Re-run buttons need a `node` script in the repo
(`rerunCommand`); without one, re-run from a terminal and convert the new report with `--rerun-of`.

**HTML-only Playwright report.** A Playwright HTML report is mostly traces and screenshots (about 8 MB per failed
test; a full module's report is often 1 GB). `scripts/strip-html-report.mjs` writes a copy with every test, result,
error, step and text attachment (stdout, error context, JSON) and without screenshots, videos and traces, so it is a
few MB. Their entries are taken out of the report's data, so the page shows no empty sections. The original report
is not changed, and the tests run as before (no Playwright config change). The dashboard keeps its reports this way.
The copy folder must be outside the report and must not hold it (`--force` empties it first). Attachment files are
taken from the report's `data/` folder only; links are not followed.

```
node <ai-kit>/scripts/strip-html-report.mjs playwright-report reports/light           new or empty folder
node <ai-kit>/scripts/strip-html-report.mjs playwright-report reports/light --force   replace it
```

**Run module (a recorded run from the dashboard).** **Run module** in the top card runs a module with the repo's
recorder as a dashboard job (live output, Stop, one test run at a time with the recorder's lock), from `runCommand` in
`run-history.config.json`:

```json
"runCommand": {
  "single":   { "cmd": "node {recorder}/record.mjs tests/{module}",
                "options": { "label": "--label {value}", "grep": "--grep {value}", "grepInvert": "--grep-invert {value}",
                             "project": "--project {value}", "headed": "--headed" } },
  "parallel": { "cmd": "node {recorder}/record.mjs --parallel --modules {module}",
                "options": { "label": "--label {value}", "accounts": "--accounts {value}", "noSweep": "--no-sweep" } },
  "stop": "node {recorder}/record.mjs --stop",
  "progress": "{folder}/.local/progress",
  "projects": ["chromium-website", "chromium-admin"],
  "envExample": ".env.example",
  "envSkip": ["QA_STORAGE_STATE", "QA_ADMIN_*_DISPLAY_NAME_*"],
  "allure": { "env": "KCT_ALLURE", "dir": "allure-results" },
  "authFiles": ["auth/*.json"],
  "before": [{ "id": "fresh-login", "label": "Remove saved logins first", "cmd": "node {recorder}/record.mjs --clear-auth", "on": false },
             { "id": "env-check", "label": "Check the .env names", "cmd": "node <script> --module {module}", "on": true }],
  "switches": [{ "id": "post-modernization", "label": "Post-modernisation locators", "help": "…",
                 "env": "QA_POST_MODERNIZATION", "onValue": "true", "offValue": "false", "on": false }]
}
```

**Switches** are checkboxes under **How it runs**: ticked sets `env` to `onValue` for the run, unticked to `offValue`
(so the repo's `.env` cannot turn it on unseen; without `offValue` the name is left unset), and `"on": true` ticks it
by default. A switch's name leaves the **+ Add variable…** list, and the server refuses it as a variable. A secret
name cannot be a switch. Presets and the kept choices remember the ticked switches; a preset saved before the switch
that set its name as a variable ticks it from that value.

Every command is `node <script in the repo> …` or `node {recorder}/record.mjs …` (no shell); each option value goes in as one argument; the dialog only
shows the options the picked runner's template has. **Environment for this run**: names from `envExample` only
(`NAME=` lines, and commented ones written `# NAME=`; an explanation in a comment such as `#   WEB   = website` is
not a name), less `envSkip` (exact names or `*` patterns: names the runner sets itself or nothing reads), and
never a secret one (a name with a part such as PASSWORD, TOKEN, SECRET, MFA, OTP, EMAIL, LOGIN, USER, KEY, AUTH,
RESET or LINK; split on `_`): they are not listed and the server refuses them; values are one line, and a URL that does
not look like a test environment is refused; `.env` is not changed. **Retries per failed TC** (under **How it runs**):
Default keeps the recorder's `KCT_HISTORY_RETRIES` (shown, from the run-history folder's `.env`; 1 when unset), or 0
to 3 for this run and its automatic reruns (`KCT_HISTORY_RETRIES` for the run only; `.env` is not changed). A TC that
passes only on a retry is recorded as Flaky; with 0 a failure is final and nothing is Flaky. **Before the run**: the
`before` steps (ticked when `"on": true`), in the config's order; one that fails stops the run.
`record.mjs --clear-auth` (kc-app-testing: **Remove saved logins first**, off by default) deletes the saved sessions
matching `authFiles` (a folder in the repo, then a file name with `*`; only files git ignores, never a tracked one),
so the setup projects and persona fixtures log in again; it refuses while a recorded run holds the lock. **After the run**: re-run what still fails up to 3 times (each a
recorded rerun, through `rerunCommand`; it stops when nothing fails), and keep the run's Allure results (the files the
run wrote, text only, as a zip with its kept report). The module tiles show each module's TC count in the code (`tests/<module>` on the branch checked out) and its last full
run, or its last run of any scope when that is newer (a filtered run is partial). Under **Only TCs matching**, examples
built from the picked module's own TC IDs (a range such as `TC-NUM-(00[1-9]|01\d|020)\b`, some TCs, one TC) fill the
field on a click. **What runs** shows the checked commands before you start;
**presets** keep a set of choices per repo (`~/.ai-kit/run-history/run-presets.json`). It needs `rerunChecksHost: true`:
the recorder checks the base URL host of every dashboard run itself. While it runs a card above the tabs shows the
step, the time and the last full run's time, with **Output** (the terminal, in the drawer as for every job), **Stop
after current tests** (shown when the repo has `runCommand.stop`, or before the run starts: the running TCs finish and
are recorded as a partial run; no later step starts; if the stop command fails, the run goes on as it was) and **Stop
now** (ends it at once: not recorded, no clean-up; the card says the processes are ending). After the run and each
rerun the report is kept in the background ("keeping the report…"), so the dashboard stays responsive. With `progress` (a folder in the repo, or `{folder}/…`, where the
recorder keeps live counts) the card also shows the TCs finished of all, by result (passed, flaky, failed, skipped) with
a bar, and for a parallel run each shard: its phases (admin, website, the mixed run last) as done / all, waiting or
running, a small bar and the TCs running now. The page asks for them every 3 seconds (`run-history/run/progress`);
a TC counts once, with its final result. The recorder writes one JSON file per test process (`total`, `done`,
`passed`, `failed`, `flaky`, `skipped`, `interrupted`, `running` titles, `ended`) and the parallel runner a
`plan.json` (shards, phases and their test counts); only those fields are read, as numbers or short text.

**Clean up tab (leftover test data).** **Clean up test data** in the top card (or the **Clean up** tab) runs the
repo's own sweepers through its clean-up script, from `cleanCommand` in `run-history.config.json`:

```json
"cleanCommand": {
  "cmd": "node {recorder}/sweep.mjs --modules {modules}",
  "options": { "dryRun": "--dry-run", "minAge": "--min-age {value}", "account": "--account {value}" },
  "list": "node {recorder}/sweep.mjs --list",
  "result": "{folder}/.local/sweep/last.json",
  "history": "{folder}/.local/sweep/history.json"
}
```

`cmd` must take `{modules}` (only the ticked modules are cleaned), `dryRun` must be a flag, and `minAge` and `account`
(both optional) must take `{value}`: a blank option would run without it, so the tab refuses such a config. The tab
lists every module with **ready** or **no sweeper yet**, the kinds of record each sweeper cleans and its last
clean-up from here (`list`: the sweepers and the complete account slots, numbers only). Tick modules, set **Only
records older than** (whole hours, 1 to 720, default 6) and **Account it signs in with** (the complete slots `list` prints, 1 too;
without an `account` option only the default account; another slot cleans what runs with that account left behind), then **Preview (dry run)**: a job that lists what would be removed
and touches nothing. The preview shows per module and kind how many rows the keyword search listed, how many carry the
runtime tag, how many are too new (kept) and how many would go, with a **names** button per kind and
**All names** (a window with ids and names, never emails, and a filter for long lists). Every question and list on this
tab opens in a window over the page, not in the row. **Remove… (preview: N)** asks first and runs the same sweepers for real: they decide again, so they remove what matches the rules then, which can be more than the preview listed (records that crossed the age limit since; the question says so and how old the preview is); the server allows it only after a preview of the
same modules, age and account that ended in the last 30 minutes and found something. **Remove without preview** (next
to Preview, asks first) removes at once: every record of the ticked modules with the runtime tag and older than the age
limit, without listing them first; the result shows what was removed. The result shows what was
removed and what failed; **Clean-ups so far** lists the removals. A clean-up signs in like a test run (ending that
account's other sessions), so it is one of the test runs: it waits for a recorded run, Run module and Re-run wait for
it, and the repo's script takes the recorder's lock and checks the base URL host (as for every dashboard run). The
result and history files come from the repo, so only the known fields are read, as numbers or short text.

**Reports tab (kept run reports).** The dashboard keeps such a copy of the Playwright HTML report of each recorded
run, so a report outlives the next run (which overwrites `playwright-report`) and the repo's own archive pruning. It
looks in the repo's report folders, `reportDirs` in `run-history.config.json` (paths inside the repo, `*` for one
folder level; default `playwright-report` and `reports/runs/*/html`), and keeps a report when it started during a
recorded run (start time within the run's start and end, two minutes either side; when two reports fit one run, the
one that started closest to it); reports of runs that were not recorded are left alone, and so are folders that a
link takes outside the repo and runs whose ID is not a plain name. It looks when the tab opens (at most once a minute, or **Check for new**) and when a
dashboard rerun ends. A report that is only in `playwright-report` is replaced by the next run, so open the tab after
such a run to keep it. The copy's text attachments are put in the page (up to 1 MB each), so it is one file of a few
MB. Kept in `~/.ai-kit/run-history/reports/<repo>/<run id>/`, never in the repo. The newest 20, 30 or 50 reports
of each module (by run start; default 50) are kept; **pinned** ones are kept on top of those; a report removed by hand or by the
limit is not taken again. **Open** shows it in a new tab, sandboxed: the report's own scripts run without access to
the dashboard, its sign-in or its API, and with no network (its data is in the page). **Download** gives a zip
(open `index.html` from it). A run with a kept report has a report link in Runs and a **Report** button in its
detail.

| Section         | What it shows                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Top             | One card: repo and module (each in its own tinted box) with **Re-run N failure(s)** (see below) on the right; under them the latest run: when, label, branch and commit, runner, environment, TCs, runs and reruns, **Details →**; below a divider **Sheet** (import, the imported file, the copy for the sheet), **Export** (CSV, printable report), **Compare** (any two runs), reload and settings (run-history folder, run files path). Under the card, one strip with the latest run's Pass, Fail, Flaky, Skipped, first-run and final pass rate, each with the change against the run before and the two rates with a small trend line; click a count to open exactly those TCs in the grid (their final result in the latest run, which a later partial run does not change), a rate for the run |
| Runs            | Folded by default, above the tabs: the summary line shows the run count, runs left out, the newest run and the last pass rates. Open it for the table (TCs run, pass / fail / flaky, first and final rate, how long it took; a run of part of the module is marked _partial_) with **In** (leave a run out of everything; the file stays; the box in its header includes or leaves out every run of the module at once), label edits, a re-run button and an RCA sheet download per run                                                                                                                                                                                                                                                                                                                 |
| Overview        | Pass rate per run as columns split into pass / flaky / fail, the final rate on top and the first-run rate as a dashed tick (hover a column for its numbers and run time, click it for the run); **Show partial runs** adds the partial runs as lighter columns (their own TCs only); beside it the latest run's fail categories as bars (click one for those TCs) and its run time against the usual (link to the Run time tab)                                                                                                                                                                                                                                                                                                                                                                         |
| Run time        | The latest run's full time: how long it took (start to end), its reruns, both together, the usual (median of up to 10 runs before), the TCs' times added up (above the wall time when they ran in parallel) and the average per TC. **Run times** per run. **Slowest TCs**: the 10 slowest of the latest run, and the TCs that **got slower** (passed in 1.5× their usual time and at least 15 s more). **TC times**: every TC's time in the latest run with a bar, its usual time, the change, and its time in up to 8 earlier runs; search, Pass / Fail / Flaky chips, sort by slowest, most slower than usual, or TC. Times are the first run's, all tries of a TC; reruns are not included                                                                                                          |
| Run detail      | Click a run: when, how long, branch and commit, runner, environment; its reruns; **against the run before** (fixed, new failures, still failing, new TCs, TCs not in the run); its errors by group; every TC with first and final result, tries, time, category and error, with status chips and search; the **RCA sheet** download                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Compare         | Any two runs, picked from lists grouped by branch with their labels (e.g. before and after an FE drop): both runs' results and the final pass rate change, then fixed, new failures, still failing, new TCs and TCs not in the newer run                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| TC grid         | One row per TC, one cell per run (final result, ring = changed by a rerun), passed n of m runs, streak, flips (Pass ↔ Fail changes); status chips with counts, live search (`/` focuses it, Esc clears), submodule, priority, fail category, branch, runner; sort by most failing, most unstable or lowest pass share; **Show partial runs** adds each partial run as a column (round cells; empty for the TCs it did not run), while passed, streak and flips still count full runs                                                                                                                                                                                                                                                                                                                    |
| Needs attention | New failures, failing 3+ runs in a row, flaky (Flaky status or 2+ Pass / Fail flips), passed on rerun (each with a copy-IDs button), errors of the latest run grouped by message (each says since when and in how many runs), and the **error history**: every error across the shown runs with first and last seen, runs it appeared in (of the runs since), its category, and whether it is still open or no longer seen                                                                                                                                                                                                                                                                                                                                                                              |
| Run module      | Top card, beside Re-run: module, label, single or parallel runner and its options (accounts, sweep, headed, project, TC filters), environment for this run (non-secret names), steps before, automatic reruns and Allure results after, presets, the commands that will run; then a card above the tabs with the step, time, live TC counts (by result, and per shard and phase for a parallel run), **Output**, **Stop after current tests** and **Stop now**, and what was recorded. A parallel run needs the repo's `scripts/run-parallel.mts` hooks (`KCT_EXTRA_REPORTERS` for the counts, `KCT_STOP_FILE` for the gentle stop): on a branch without them the Parallel card and the live card say so, the run goes to the end, and Stop now records nothing                                         |
| Clean up        | Modules with a sweeper (ready / no sweeper yet), the kinds each cleans and its last clean-up; age limit and account; **Preview (dry run)**, then per kind listed / match the tag / too new / would remove with names, **Remove… (preview: N)** (asks first; only after a recent preview of the same choices; the sweepers decide again, so it can remove more than the preview listed), or **Remove without preview** (asks first), what was removed and failed, **Clean-ups so far**                                                                                                                                                                                                                                                                                                                   |
| Reports         | The kept HTML reports of this module's recorded runs (or all modules): run start with rerun / partial / stopped / pinned tags and its label, the report's pass / fail / flaky (and skipped) in their own columns, test time and size, **Open**, download as zip, pin, remove; how many are kept, their size, the keep limit (10 / 15 / 20) and **Check for new**                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| Sheet view      | The imported sheet (Excel or CSV) joined by TC ID: recorded result, the sheet's result columns, the **computed status** from the config rules next to the sheet's own, value counts of category columns (click one to show only those rows), search, and a toggle for the rows whose status column differs                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| TC detail       | Click a TC: its history strip, passed n of m, every run with first and final result, last error, its sheet fields                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |

**Sheet** menu: import the test-case sheet (an Excel file with several tabs asks which one) and copy for the sheet
(latest result per sheet row in sheet order, rows without a TC ID left blank, to paste under the header; fail category;
TC + result + category). **Export**: CSV, or a printable report (print to PDF). Every module reads its sheet with the
repo config's default `sheet` layout unless it has its own (`modules.<module>.sheet`); the menu says which. A sheet that
does not fit the layout is highlighted (red dot on **Sheet**, the reasons in the menu, a warning on top), checked from its
content: TC IDs in the TC ID column, KC result and fail category values the rules know, wide enough for the last column
used. While it does not fit, **Copy result column** and **Copy fail category** are off (they paste by row and column);
the TC + result copy stays. Rows whose ID is not a TC ID never join the runs. With no layout at all the menu and the Sheet view say so; a sheet
imported before that is kept. A module with no recorded run yet shows the command that records it.

**Re-run** (when the config has `rerunCommand` templates): the top bar, each run, each error group, a failing TC and
the run detail can re-run what still fails. The page asks first and shows the command; the run then starts as a
dashboard job (live output, Stop) in the repo folder and is recorded as a rerun of that run, and the page loads the
result when it ends. The page sends the TCs it shows as still failing (the `some` template, also for "all"), so what
runs is what it shows, whatever **Include** leaves out. One recorded run at a time: another rerun, or the recorder's
lock (a recorded run started in a terminal), refuses it. Only `node <script inside the repo> …` or `node {recorder}/record.mjs …` is accepted
from the template; run and TC IDs are put inside its words (no shell); the test process gets the dashboard's own
environment without the kit's Jira / GitHub tokens. A run recorded on a host that does not look like a test
environment is refused (same rule as `/qa rerun`); a run with no recorded host only when the repo's config says its
recorder checks the current host (`rerunChecksHost`). **Stop** asks first: it ends the run at once, so nothing is
recorded and the tests' own clean-up does not run; the recorder's lock it leaves is removed once all of the run's processes have ended. When the lock refuses a rerun,
the message names the lock file to delete if no run is going on. Each place also has **Copy command** to run it in a terminal.

What counts: a TC skipped in a rerun keeps its earlier failure, and a rerun only changes TCs that failed in its run.
A **partial** run (a few TCs or files, a narrowing option, or stopped; written by the recorder as `run_scope`) is not the
latest run, a trend point or a grid column (unless **Show partial runs** is on, in the grid and the Overview only), but its results are still the newest result of their TCs, and it counts for
the full run before it like a rerun (up to the next full run): a failure it fixed is closed in that run's final result
and left out of **Re-run**, and the run detail lists it under **Later partial runs**. A fail category
a person set is carried to the same error later before a suggestion is. The "differs" flag in the Sheet view compares
the sheet's status with the rules its formula can follow (not those using GL's own category).

Tabs, filters and search redraw in the browser; data is read again on Refresh, after a change, and on the dashboard's
auto refresh. Pass rate = Pass ÷ (Pass + Fail + Flaky); Flaky is never counted as a
pass. Choices and imported sheets are kept in `~/.ai-kit/run-history/`.

**Fail categories.** When the repo's config lists `failCategories`, every failed TC of a run can carry one: set it in
the TC detail (per run) or for a whole error group under _Needs attention_. A value is **suggested** from the error text
(`failCategorySuggest` patterns, e.g. a test that throws `[Account gap] …`) or **carried** from the TC's previous failure
with the same error; both show in italics with `?` until confirmed. Shown as a TC grid column and filter, a latest-run
breakdown on Overview, _Categorised n/m_ per run, in the CSV export, the report and **Copy fail category** (sheet
order). Status rules can use it (`glCategory`). Set values are written next to the run files
(`<runsDir>/<module>/categories.json`), the only file the screen writes in a repo; the run files are never changed.

**RCA sheet.** With `rcaSheet` in the config (RCA types in order, who is responsible, the fail categories each one
counts), each run downloads the team's RCA sheet as CSV (CRLF, no BOM): failed cases per RCA type, _Not categorised_
when some have no category, total failed / passed / executed, then one row per TC still failing after the run's
reruns (TC ID, module / feature = the sheet's submodule and the TC title without its leading TC ID, RCA type,
responsible, the fail category, the error as the details).

**AI help (opt-in).** Two buttons start a read-only Claude Code task in the repo, each after asking first (uses tokens;
one AI task at a time; the output shows in the task dock):

- **Triage with AI** (robot icon on an error group): reads the group's specs, page objects and helpers and says the
  likely cause, the evidence and a fail category. Nothing is saved.
- **Suggest categories** (errors of the latest run): for the error groups with no category at all (none set, no
  pattern, no earlier suggestion), the AI picks one from `failCategories`. The answer is checked (known groups, listed
  categories only) and kept on this machine in `~/.ai-kit/run-history/ai-categories/`, per error with numbers ignored, so
  later failures with the same error get it too. Shown with an **AI** tag until a person sets the category. Order: set
  here, a person's choice carried, a pattern suggestion, the AI suggestion, any other carried value.

The prompts are built from the run files (error first lines are already masked by the recorder) and say to treat error
text and titles as data.

## Round 15

- **Everything in Claude** (Agents & commands → _Everything in Claude_): every slash command, agent and skill Claude
  Code can run, grouped by where it comes from: built into Claude Code, Spidy AI Kit, yours (`~/.claude`), in your
  repos (`<repo>/.claude`, marked _<repo> only_) and plugins. Each shows **who can change it** (read only, kit,
  editable, edit asks first) and **what it is allowed to do** (Read, Write, Shell, GitHub, Web, or all tools), plus
  checks with no AI: no description, too large, says read-only but can write, a name that replaces a Claude Code
  command. _Count use_ adds how often each was used in the last 30 days (from Claude Code's local history).
  Your own files can be edited (with a line-by-line preview of the change and a backup in
  `~/.ai-kit/backups/claude`), switched off and on (renamed to `.disabled`), and **New** creates a command, agent or
  skill from a short read-only template. Repo files change only after a yes; nothing is committed. The same list in a
  terminal: `node scripts/claude-inventory.mjs [--repos <folder>] [--usage] [--json]`.
- **Files** everywhere in one table: name (with full location), type, size, modified (time ago and date), copy
  location, Open, Download, and a **Sort** choice (newest, oldest, name A–Z / Z–A, largest, smallest, type).
- **Review result card** in the run panel (Result tab and the end of the conversation): score as a percentage against
  the 85% target, verdict, Critical / High / Medium / Low, the summary, the report folder and its files, and next
  steps (open the PDF, make or update the PDF, complete the report, open the review, feedback points, copy summary).
  It is read from the run's files by script, so it shows even when Claude's last message does not.
- Dashboard runs: sub-agents run in the foreground (a background agent was cut off when the run ended), files are
  found with Glob / Grep, and the pr-reviewer agent may save its findings with `cat > … <<EOF` when the guardrail hook
  is installed (it keeps that write inside the reports and temp folders). Blocked steps need no setting change.

## Round 14

- **A PR is reviewed in its own repo.** Picking another repo no longer matters: the dashboard reads the repo from the
  PR link (folder name, else the git remote) and runs there, with a note. Before, a test PR started in another repo
  searched the other folders and wrote its report into the wrong folder.
- **Reviews use the pr-reviewer agent, as in the terminal.** An earlier dashboard note told Claude to do the review
  itself; that run then wrote a findings file without title, PR link, summary, verdict or score, so the PDF had no
  summary and the list said _Scan only_. The note is gone. A findings file that still lacks them is reported at the
  end of the run (a script check), and the list works out the verdict and score from the findings with the kit rule.
- **Tokens saved**: the same PR on the same commit asks _review again?_ first; `/re-review` with no earlier review runs
  the full review; every run is told to stay in its repo and to ask one short question with options when something is
  unclear or costly (answer in the chat; the run continues).
- **Live**: Flow shows tokens as they are used; Pull requests rows show a run in progress (or waiting for your answer,
  or paused) and open it; Activity → Running and recent lists Running / Waiting for you / Paused / Done / Failed,
  refreshed every 2 seconds, and a finished run can be taken off the list. **Activity** sits under My queue.
- **Files in this run** show the date, time, size and full location, with a copy button.

## Round 13

- **Feedback points**: Open / Merged / Closed / All before picking the pull request.
- **Look**: _Surprise me_ theme (a different theme each time the dashboard opens), a bigger Spidy logo, the PR
  **Actions** menu as a card with icons and short help (same options), and gentle motion on menus, picks and panels
  (off when the system asks for less motion).
- **Flow** view in every Claude run: start-up, Claude thinking and tool time, each step grouped by kind (scan, rules
  read, scripts, git / gh, writes), sub-agents as branches with their own steps, blocked steps marked, slowest steps.
- **Pause / Resume**: an AI run pauses (keeps its Claude session) and resumes where it stopped.
- **/re-review without an earlier review** of the PR runs the full `/pr-code-review` instead (dashboard and the
  command itself).
- **Why runs were slower than in the terminal**: a dashboard run cannot ask for approval, so plain read-only shell
  steps (`cd`, `ls`, `pwd`, `wc`, `head`, `tail`, `echo`) were refused and Claude tried again another way. They are
  allowed now; anything else blocked shows in the Flow view. Health → **Commands in sync** compares the commands and
  agents Claude Code runs (`~/.claude`) with the kit and shows the update command when they differ.

## Round 12

- The dashboard is now called **Spidy AI Kit** (name, browser tab, Spidy as the logo). Commands, folders and
  settings keep their names (`/dashboard`, `npm run dashboard`, `~/.ai-kit`).

- **Feedback points**: pick a repo and then a **Pull request** to see only its points; a High / Medium / Low bar
  with counts switches the priority. _Is it valid?_ opens the run; **Save** in the run panel keeps the answer on its
  point (with the verdict) until you remove it.
- **Saved answers**: any run's answer can be saved (Activity → Saved, kept in `~/.ai-kit/saved.json` across restarts).
  Remove one or **Clear all** (a backup is kept). Pages also remember their filters and picks; Settings → General →
  _Reset filters and picks_ clears them.
- **Back** button on every page (previous dashboard page, or Home). **Projects** sits right under Home.
- **Home** starts on Settings → _Default repo_ until you pick another repo; Who opens PRs follows the repo.
- **Docs & reports**: name, type, size, modified and Open / Download in fixed columns; every folder opens and
  closes under any filter; _Open all / Close all_ removed.
- **Tables** scroll sideways inside their card when they do not fit; Activity shows its tables one under another.
- **Faster**: Browse probes drive letters in parallel with a short timeout (an offline network drive used to stall
  it) and reads folders without blocking; repo facts and review runs are read again only when they change.

## Round 11

- **Module progress** lists modules by where they came from: one group per imported file, per repo's test folders,
  and _Added by hand_. Each group can be folded and removed. Removing an imported file removes the modules made from
  it; importing the same file again keeps them tied to it. **Start again** clears every module, sheet and the history
  for the project (the old file is kept as `~/.ai-kit/tracker/<project>.json.bak`). Every remove asks first.
- **Home** has a **Repo** dropdown next to the project: pick a repo and the numbers, reviews, PRs and people on Home
  show that repo only; it stays on Home. The number tiles have their box again.

## Round 10

- **Home**, top to bottom: the project dropdown (with its repos as links), six clickable numbers (open, merged,
  waiting, reviewed, average score, Critical + High), Needs attention | Recently reviewed, Quick start, Pull requests by
  repo | Who opens PRs, Module progress | My queue. The last sync time is under the project name on the left.
- **Rules & ideas** is one page: My local rules, Rule ideas, Kit checklist, project rulebooks, overlays, review steps.
  Every rule opens on a click (check, when to flag, section, file); _View the whole file_ shows the rule file rendered.
- **Feedback points** are one line each; a click opens the comment, the code it is about and the replies. _Is it
  valid?_ is one short read-only Sonnet run on the comment and its diff lines; an outdated comment is answered without AI.
- **Docs & reports** shows the reports folder as folders, with the file count of each folder (sub-folders included).
- **Projects**: each project with its repos (score, open PRs) and its own checklist (also in My queue).
- **Module progress**: an imported sheet can be opened again (_Change the import_) or removed.
- **Health → Guardrails**: _Your own guardrails_ (block or ask on a command or file pattern, kept in
  `~/.ai-kit/guardrails.json`), a box to test any command, and _Suggest with AI_. **Evals**: your own cases in
  `~/.ai-kit/evals`, _Score a run_ (script, no AI).
- **Activity → Report**: runs per day (AI and script), time, tokens, new tokens and cost by task, model and repo,
  slowest runs, every run, and a CSV download.
- **Trends**: a score donut (on target / close / low) and the average score of each repo instead of the line chart.
- **Settings → Appearance**: an accent colour (colour picker or presets) on top of any theme.
- **Token counting**: dashboard runs now count sub-agent tokens (`modelUsage` of Claude Code's result), and the token
  meter counts each reply once with its final output count (Claude Code writes several rows per reply; the first one
  was kept before, so output tokens were too low).

## Round 9: overview, tracking and your own rules

The left menu is grouped: **Home**, **My queue**, then **Review** (Pull requests, Feedback points, Reviews, Rules &
checklist, Rule ideas, Trends & people), **QA & testing** (Module progress, Tests, Agents & commands) and **Kit** (Docs &
reports, Health, Tokens, Connections, Activity, Setup guide). Click a group to open or close it.

| Screen            | What it does (all script-only: no AI, no tokens)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| ----------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Home              | Project dropdown (switches the project), open / merged / waiting PRs from GitHub, kit reviews and score, PRs by repo, module progress, needs attention, recent reviews, My queue                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| My queue          | Tasks, checklists, reminders and **scheduled workflows** (kit scripts only: doctor, check, triage, history, locators, coverage, preflight, trends), once or daily / weekdays / weekly. Reminders pop up (and as desktop notifications if allowed) while the dashboard is open; workflows run at their time while it runs. Also lists PRs waiting for your review, your open PRs and reviews with Critical / High open                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| Feedback points   | Every review comment on the newest open PRs (people, CodeAnt, Copilot, CodeRabbit …): inline threads, review bodies and conversation, with a priority read from the reviewer's words (High / Medium / Low). Filters, search, **Save as rule idea**, **Is it valid?** (asks Claude, read-only). Also in the PR **Actions** menu                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| Rules & checklist | **My local rules** (add, edit, remove, _Export for a PR_), the kit lenses, the project rulebooks, overlays and the review steps, with search. The copy button on a kit rule makes a local rule that **replaces** it on this machine                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| Module progress   | Modules with test cases, passed / failed / blocked, status, owner, dates, PRs, comments and attachments. Import an **Excel (.xlsx) or CSV** sheet (columns guessed from the header, change any; merge or replace), add by hand, or **From test folders** (each `tests/<module>` folder, and each module **Run history** records even without such a folder, so any framework works through the JUnit converter; the total is every TC a module is known to have: tests in its specs, TCs recorded or in its imported test-case sheet; pass / fail from the newer of the last `/qa triage` and, for a module the repo records, **Run history**: latest result per TC, left-out runs not counted, flaky counted as blocked; each row says where its results come from and when). After that, opening Module progress refreshes those modules' results on its own (at most every 30 seconds; no module is added, and owner, dates, comments and a status a person set stay); the line under the buttons says when. Owner and dates columns show once a module has them. Status donut, pass / fail bars, history, imported sheets viewable, **PDF report** (or a printable web page when no browser for PDF is found) |
| Docs & reports    | Every report the kit wrote (review PDFs, summaries, web reports, findings, `docs/reports` of each repo, progress reports), filter by kind and repo, open or download                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |

**Local rules.** Approved rules (Rule ideas → _Approve_, or Rules → _New rule_) go to `~/.ai-kit/local-rules/local-<lens>.md`.
The scan lists them like any overlay (`code-review/scripts/stack-detect.mjs`), so every review on this machine uses them at
once; a kit update keeps them and no repo is changed. _Export for a PR_ copies them with a `HOW-TO-ADD.md` to a folder you
pick; bring them into the ai-kit repo on a branch and raise a PR. After `install.mjs --update` the reviews pick them up from
the installed scan script.

**Review form.** _What is this PR?_, _Review depth_, _AI model_ and _Checklists for this review_: kit checklist (always),
my local rules, my kit rules, AI beyond the checklist (gap pass).

**Settings.** _General_: auto refresh and its interval (the top bar shows the last sync). _Appearance_: Light, Dark,
Spidyverse, Ocean, Forest, Sunset and High contrast. Browse opens the current Windows folder dialog (newest first in the
page browser).

## Safety: nothing is pushed, code is not changed

- Runs started here **never commit, push, merge, rebase, tag, open a PR or post to GitHub**. Claude Code gets those
  commands as disallowed tools, and the guardrail hook (rule **M8**, `AI_KIT_NO_PUSH`) blocks the rest
  (`gh api` writes, `post-review-comments.mjs` without `--dry-run`). `/ship` runs only in your own terminal.
- **File edits are off by default** (Settings → Safety). Every AI run is then read-only: Claude reads, searches and runs
  the kit scripts, and only the reports folder is written (`AI_KIT_READ_ONLY`, `AI_KIT_WRITE_ROOTS`). Turn it on to get
  _Let Claude edit files_ per run (still off by default and confirmed each time).
- `/update-rules` may change the kit's own rule files, after your yes, and nothing else.

## Getting started

On the first open (after the folder setup) a six-tip tour points at Pull requests, New task, Reviews, Spidy,
Connections and the bell. Take it again from the bell → _Take the tour_.

## Share a review

A review page has **Copy summary**: a short text with the result, the score, the counts, the must-fix findings
(Critical, High, mandatory) with their place, and the report name. Formats: Slack, Teams / GitHub (markdown), plain
text for an email.

## Notifications

Tips and warnings on the pages have an **X**; a closed tip stays closed (bell → _Show closed tips_ brings them back).
The **bell** at the top right keeps every notice of the session: finished tasks, saved settings, new review results.

## First start

When no folders were confirmed yet, a short setup asks for the **repos folder** and the **review reports folder**
(with what it found, and a Browse button). Nothing is fixed to one machine: the reports folder is the dashboard
setting, else the kit's own setting (`~/.code-review-kit.json`), else a `review-reports` folder next to the kit or
inside the repos folder. Reviews started from the dashboard write to the folder it shows (`CODE_REVIEW_REPORTS_DIR`).

## Screens

| Screen            | What you see                                                                                                                                                                                                                                                                                                                                                                                    | Buttons                                                                                                                                                         |
| ----------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Home              | PRs reviewed, reviews in 30 days, average score, open Critical + High, what needs attention, recent reviews                                                                                                                                                                                                                                                                                     | Quick start tasks                                                                                                                                               |
| Pull requests     | Open / closed / all PRs of every local repo on GitHub: author, state, reviewers, the kit's review score; open a row for commits, last committer, size, each reviewer's decision and who approved                                                                                                                                                                                                | Actions per PR: /pr-code-review, /re-review, /address-review, /verify-functional, /review-report, Explain (Ask Claude), open the kit review, GitHub, a terminal |
| Reviews           | Every reviewed PR: score, merge result, findings per severity, runs; search and filters                                                                                                                                                                                                                                                                                                         | Review a PR (AI)                                                                                                                                                |
| Review page       | One PR, run by run: score, merge result, summary, residual risk, findings (filter by severity, fix gate, text), dismissed scan hits, report files (PDF, HTML, summary)                                                                                                                                                                                                                          | Re-review with AI, copy a finding as a comment, mark a finding as a false positive                                                                              |
| Trends            | **Review scores**: score over time per repo, Critical / High per repo, most frequent rules. **People**: pick the project's repos or one repo; who opens PRs (open / merged / closed), who reviews (reviews, approvals, changes asked), with a _7 days_ column; bots left out                                                                                                                    | Trends report (text); last 7 / 30 / 90 / 180 days                                                                                                               |
| Rule ideas        | Lessons from review comments that no rule covers yet (waiting, added, rejected)                                                                                                                                                                                                                                                                                                                 | **Approve → kit rule** (pick the checklist: general, UI, API, frontend, backend, project), Reject, Add your own, Turn waiting ideas into rules                  |
| Agents & commands | **My kit** tab: your own agents, slash commands and rules (see below). Other tabs: every kit agent (api-tester, qa-scope, regression-writer, test-fixer, ui-tester, pr-reviewer, plus your own in `~/.claude/agents`) and every kit command, marked _read-only_, _writes files_ or _changes things_                                                                                             | Run an agent with a task, run any command with its arguments, or Ask Claude anything in a repo; optional _let Claude edit files_                                |
| Tests             | Pick a repo                                                                                                                                                                                                                                                                                                                                                                                     | Triage last run, run history, fragile locators, coverage, pre-run check, quality check, AI triage, self-review before push                                      |
| Health            | **Doctor** (project, kit, Claude Code, the doctor per repo), **Guardrails** (every rule and its level, production hosts, protected branches, recent blocks and questions), **Evals** (golden cases)                                                                                                                                                                                             | Run the doctor; read-only otherwise                                                                                                                             |
| Token usage       | Tokens per command from the token meter (7 / 30 / 90 days)                                                                                                                                                                                                                                                                                                                                      | —                                                                                                                                                               |
| Connections       | GitHub, Jira and Confluence: connected or not, account, last 4 characters of the token, REST / MCP choice; GitHub CLI login; every MCP server in Claude Code and Cursor                                                                                                                                                                                                                         | Connect (test, then save), Test, Disconnect, REST only / REST then MCP / MCP only, log `gh` in, turn MCP servers on / off                                       |
| Activity          | Every task started from the page, with its output                                                                                                                                                                                                                                                                                                                                               | Open, stop                                                                                                                                                      |
| Settings          | Folders (Browse) and default repo; **projects** (add, edit, switch); **AI models** per kind of task (reviews, tests, agents, chat; _Use recommended_ = Opus for reviews, Sonnet for the rest); **token saver**; default gap pass; **your instructions** (all / reviews / testing); Claude Code path and allowed tools                                                                           | Save                                                                                                                                                            |
| Spidy             | A movable helper (drag it anywhere). **Home**: the spider at the top, _Hi, I am Spidy_, what it does, suggestions and recent tasks, and the chat box at the bottom; ask a question or type a `/command`, pick the repo and model, suggestions, recent tasks. **Chat**: the run's Conversation, Terminal and Result, replies, maximize. The **Terminal** menu item opens Spidy as a kit terminal | —                                                                                                                                                               |

Every task opens a side panel:

- **Conversation** (AI tasks): Claude's messages, its steps (show / hide), and your replies. **Terminal**: the raw
  output in a terminal view, with the exact command at the top. **Result**: the final answer, formatted.
- **Reply** while the task is open: type an answer, or click a quick reply read from Claude's question
  (`yes pdf`, `yes`, `no` …). The reply continues the same Claude session (`claude -p --resume <session>`), so
  "Create a PDF? Reply `yes pdf`" works as in the terminal. Tick _Let Claude edit files_ for one reply when needed.
- **Files from this run**: PDFs, summaries and findings written under the reports folder, to open or download.
- **Download**: the result (`.md`) or the full output (`.txt`); copy the output or the command.
- **Terminal** button: opens a real terminal window in the repo (Windows Terminal or cmd, Terminal on macOS).
- **Minimize**: the task keeps running in a dock at the bottom right; a notice says when it ends or waits for a reply.

A review page has **Download** for the PDF, summary (`.md`), web report and findings (`.json`) of each run. Each finding
has **Explain** (Claude explains it in easy words with the fix), **Save as rule idea** and **Not a real problem…**.
The run panel and Spidy can be maximized; Claude's final answer is shown once (it repeats its last message).

## Every AI run: Options

Reviews also ask **What is this PR?** (detect it, UI / end-to-end tests, API tests, frontend, backend, frontend +
backend) and **Review depth** (Full, or Quick: scan + Critical / High only, no open-review research; the report is
still written). From the dashboard a review runs in the main session instead of the `pr-reviewer` subagent (the run is
read-only anyway), so every step shows and it is faster.

The run panel has **Stop**, **Resume** (continues a stopped run in the same Claude session), **Retry** (removes the
run and starts the same task again from the beginning) and **Files (n)** for the reports the run wrote. Quick replies
show only the answers Claude itself offered (`yes pdf`, `yes all`, `reject 2` …).

- **Model**: the Settings choice for that kind of task, or another one for this run (replies can switch model too).
- **Your instructions**: added to the run on top of the kit rules and checklist (`--append-system-prompt`), plus the
  standing instructions from Settings.
- **Attachments**: upload files (test cases as CSV / Excel, a script, a spec, screenshots; up to 8 MB each) or pick a
  file on this computer. Claude gets read access to them for that run (`--add-dir`). Files with tokens or keys
  (`.env`, keys, `integrations.env`, `~/.claude.json`, anything in `~/.ai-kit`, `~/.ssh` …) are refused.
- **Gap pass** (reviews): after the checklist and the mandatory open review, a second look for what the rules missed;
  new findings carry `source: open-review`. On by default if set in Settings.

## Token saver

On by default. Script-only commands (`/doctor`, `/check`, `/help`, `/qa triage | history | locators | coverage |
preflight | impact | defects | report | rerun`) run their script directly from the page and from Spidy: seconds, no
model, no tokens. Everything that needs judgement goes to Claude, which still uses the kit scripts for the
mechanical steps. Set GitHub to _REST only_ in Connections to keep MCP tool lists out of every chat.

## My kit: your own agents, commands and rules

_Agents & commands → My kit_ adds your own files **next to** the kit's; nothing of the kit is changed or replaced.

- **My agents** (`~/.claude/agents`) and **My slash commands** (`~/.claude/commands`): Claude Code uses them in every
  project, and they show on the Agents and Commands tabs (_Your own_) and in Spidy (type `/name`).
- **My rules** (`~/.ai-kit/my-rules`): each rule has an on / off switch. Switched-on rules are added to every AI run
  from the dashboard, on top of the kit rules. _Use my rules in Claude Code too_ adds a marked import block to
  `~/.claude/CLAUDE.md` (a copy is kept first), so terminal and IDE sessions read them as well; untick to remove it.
- **Import a file** picks a `.md` file on this computer (Browse) and shows a preview first; **Write a new one** fills a
  template from a name, a description and the text. Files up to 64 KB; files with tokens or keys are refused.
- A file with the same name as a kit agent or command is refused, so it cannot hide the kit's. _Replace_ keeps the
  old file as a backup in `~/.ai-kit/custom-backup`; _Remove_ moves it there too.
- Rules can apply to **every run** or only to reviews, tests, UI, API, frontend or backend code (a marker in the rule
  file). _Save it as → A kit rule for everyone_ turns an imported or written rule into a rule idea instead.
- Copies the kit installed in `~/.claude` (same names as kit agents and commands) are shown as the kit's, not yours.
- **Removed** lists what you removed; **Restore** puts it back.
- **Browse** opens the Windows (or macOS) file dialog; _Browse inside the page instead_ is the fallback.
- Your own instructions per run still work as before (Options → Your instructions) and are added on top.
- A rule for **one repo** belongs in that repo's `AGENTS.md` (`/update-context`); a rule for **everyone** goes through
  Rule ideas and `/update-rules`.

## Rules from reviewers

A reviewer's own rule becomes a kit rule in two steps: **Save as rule idea** (on a finding, or _Add your own_ on Rule
ideas; `/address-review` also saves the valid comments a reviewer raised), then **Turn waiting ideas into rules**,
which runs `/update-rules` with permission to edit the kit's rule files. Nothing is added without your yes; _Reject_
stops an idea from coming back.

## Where the data comes from

| Data                    | File                                                                           |
| ----------------------- | ------------------------------------------------------------------------------ |
| Reviews and findings    | `<reports>/<repo>/<pr-n>/run-<n>/*-findings.json`, PDFs, HTML, summaries       |
| Trends                  | `<reports>/review-history.jsonl`                                               |
| Rule ideas              | `<reports>/rule-candidates.jsonl`                                              |
| Learned false positives | `<reports>/<repo>/learned-suppressions.yml` (written by `dismiss-finding.mjs`) |
| Health                  | `scripts/run-doctor.mjs --json`                                                |
| Token usage             | `hooks/token-meter.mjs --report --json`                                        |
| Project                 | `scripts/lib/project.mjs` (`~/.ai-kit/project.json`)                           |

The reports folder is the kit's own setting (`~/.code-review-kit.json`), else `review-reports` next to the kit.

## Connections

- **Tokens** go to `~/.ai-kit/integrations.env` (mode 600), the same file `/setup integrations` writes and the kit's
  REST scripts read. Only the keys of the tool you change are touched; every other line stays. A token is tested with
  one read-only call (`/user`, `/myself`) before it is saved, and the page only ever shows its last 4 characters.
  Addresses must be `https://`, and a redirect never carries the token to another host. A GitHub classic token with
  admin or delete scopes gets a warning: a fine-grained, read-only token is enough for reviews.
- **REST / MCP** per tool is saved in `integrations.config.json` and `integrations.env` (`GITHUB_TRANSPORT` …), which
  the kit commands already read. _REST only_ is the cheapest: the scripts pass Claude a short summary instead of
  large MCP replies, and no MCP tool list is loaded.
- **Which GitHub token a run gets**: before every run and reply the dashboard tries, in order, the token saved here,
  `GH_TOKEN`, `GITHUB_TOKEN` and your `gh` login, and hands the run (as `GH_TOKEN` / `GITHUB_TOKEN`) the first one
  GitHub accepts. An expired one is skipped and named at the top of Connections and in the run's first lines, with
  how to remove it. (`gh` itself always prefers `GH_TOKEN` over its login, so an old `GH_TOKEN` in your environment
  variables breaks `gh` in a normal terminal until you remove it.)
- A review started from the **Pull requests** screen is told the PR's real head and base branch, so Claude reviews
  that branch even when another one is checked out.
- **GitHub access** (button on Pull requests, _Accounts & repos_ on Connections): which account kit commands use
  (_Automatic_, the saved token, or any `gh` account), _Make active in gh_ (`gh auth switch`), paste a token, **Check
  access** per repo with the reason a repo is refused (token cannot see it — Resource owner must be the
  organisation —, the organisation has not approved the token, SSO not authorized, missing permission), and which
  repos the Pull requests screen lists. Pull requests use the REST API with this access; no MCP server is needed.
- **GitHub CLI**: shows who `gh` is logged in as; _Log gh in with the saved token_ runs `gh auth login --with-token`
  with the token on stdin, never on the command line.
- **MCP servers**: Claude Code (user scope and each project's local scope, from `~/.claude.json`), Cursor
  (`~/.cursor/mcp.json`) and each repo's shared `.mcp.json` (shown, never changed). _Off_ saves the server's settings
  in `~/.ai-kit/mcp-parked.json` (mode 600) and removes it: Claude Code through `claude mcp remove`, Cursor by editing
  its file after a backup. _On_ puts the same settings back (`claude mcp add-json`). Start a new Claude Code session,
  or reload Cursor, afterwards. Connectors added on claude.ai are managed in claude.ai settings.
- Scripts started from the dashboard get the saved tokens in their environment, so REST works without loading
  `load-integrations.ps1` first.

## Safety

- Listens on `127.0.0.1` only. The printed link carries a one-time key, kept in a same-site cookie; without it the page
  and the API refuse to answer. Requests with another host or origin are refused, and every change needs a custom header.
- Buttons run only a fixed list of actions (`ACTIONS` in `dashboard/server.mjs`) with checked inputs and no shell.
  A PR link must be a GitHub pull request link; a repo must be one of the listed repos.
- Anything that writes a file (quality check scan, marking a false positive) asks first.
- AI tasks run `claude -p "/<command> …"` inside the repo with the tools set in Settings. The default is read,
  search, the kit's `node` scripts and read-only `git` / `gh` commands (`git diff`, `git log`, `gh pr view` …): no
  file edits, no commit, no push. _Let Claude edit files_ adds Edit / Write for that run or reply, after you confirm.
  `node` scripts can still do what the kit's scripts do, so the kit's guardrail hook (protected branches, secrets,
  production hosts) is the real limit and still applies. One AI task runs at a time.
- Commands that commit, push, post or change kit files (`/ship`, `/address-review`, `/update-rules`,
  `/update-context`, `/dismiss-finding`, `/setup`) ask for a tick before they run.
- Report files are served only from the reports folder; report HTML is shown with scripts off.
- Every line a run prints, every download and every shown command has the saved token values (and anything that
  looks like a GitHub / Atlassian token or an `Authorization:` header) replaced by `••••(hidden)`.
- Everything is per user and per machine: settings in `~/.ai-kit`, tokens in `~/.ai-kit/integrations.env` (mode 600),
  uploads in `~/.ai-kit/dashboard-uploads` (deleted after 7 days). Another person on another laptop has their own;
  never copy `~/.ai-kit` to someone else. The folder browser hides key and settings folders and never reads file
  contents.
- GitHub data uses REST GET only, with your token; PR lists are cached for 3 minutes, people stats for 10. When
  Node gets no answer (Node ignores the system proxy on office networks and VPNs), the same request goes through
  `gh api`, which follows the proxy settings. The Pull requests screen shows the active project's repos by default
  (_all repos_ shows the rest), grouped by repo.
- Runs never overlap: the same task on the same repo / PR cannot start twice, and only one AI task runs at a time.
  Every AI run is told to work only from what it can check (files, kit scripts, git, gh) and never to invent paths,
  lines, PR details or results. Settings → Token saver can stop a run after N turns.
- A run that has only the mechanical scan shows the scan hits, the diff size, why the AI step did not finish, and,
  when it ran from the dashboard, its output and **Continue in chat**.
- **Tokens & saver** shows what every AI run from the dashboard used (tokens and cost, from Claude's own report), a
  token saver checklist with a _Fix_ link per item, and the Claude Code token meter (with setup steps when empty).
- Not built on purpose: a free shell in the browser (Spidy's terminal runs kit commands; the Terminal button opens
  your real terminal), changing guardrail levels from the page, and Cursor / Copilot as engines (no headless mode
  with the session control replies need; they keep using the kit inside their editors).
