#!/usr/bin/env node
/**
 * Read-only slash-command list. No model, no repo changes.
 *
 *   node run-help.mjs
 *   node run-help.mjs <command>
 *   node run-help.mjs flow
 *   node run-help.mjs advanced
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { updateNotice } from './update-check.mjs';

const KIT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const ADVANCED = `Step commands (the agents use these; default test automation):
  /generate-ui-tests     UI / end-to-end test (Playwright + TypeScript; /generate-e2e-tests is an alias)
  /generate-api-tests    API test
  /generate-regression   Critical-path regression spec

Code review kit:
  /verify-code           Author self-check before push
  /verify-functional     UI automation functional check (MD + PDF)
  /pr-code-review        Reviewer PR audit + merge recommendation
  /re-review             After fixes: checklist + remaining findings (PDF)
  /review-report         Final attachable report (PDF)
  /address-review        Validate PR comments, fix only after yes
  /review-help           Review kit commands and report folders

Setup:
  /doctor               Check machine + repo readiness (Node, install, gh, env names, drift)
  /dashboard            Open the kit dashboard in the browser (reviews, trends, tests, health)
  /setup integrations   Jira / Confluence / GitHub tokens (~/.ai-kit/) — node <ai-kit>/scripts/setup-integrations.mjs

Fixes / undo:
  /update-context     Add a lasting repo rule

Type /help <command> for details · /help flow for the chain.`;

const LIST = `Daily (agent mode):
  /qa       Triage, fix, re-run, new tests from a ticket (see QA below)
  /check    Gate → review scan → test impact (script, no model)
  /ship     Commit → push → PR (script, never merges) · /ship comments reads PR review comments
  /help     This list (Claude Code: /kit-help — its built-in /help takes the name)
  Plain words work too: "only API tests for KEY-123", "raise the PR".
  "check my changes", "ship it", "run affected tests" are answered by the hook with no model turn.

QA:
  /qa <KEY> [e2e|ui|api|regression|cd|all]
  /qa affected · /qa cd · /qa report   (scripts, no model)
  /qa triage [report]   Group + rank failed tests (script)   "triage the failures"
  /qa fix group <n>     Fix failing tests, test-side only (agent)
  /qa impact            Which specs use the changed files (script)
  /qa rerun group <n>   Re-run with no retries: reproducible or flaky? (script)
  /qa preflight         Check URL, login file, env, installs before a run (script)
  /qa history           Pass-rate trend, flaky candidates, recurring failures (script)
  /qa locators          Fragile locators across the suite, ranked by impact (script)
  /qa coverage [csv]    Which test cases are automated (script)
  /qa <KEY> ui from-recording   Recording → page objects + spec

Code review:
  /verify-code · /verify-functional   author checks before push
  /pr-code-review · /re-review · /review-report · /address-review   reviewer flow
  /review-help          review kit commands and report folders

Setup:
  /setup    integrations (Jira / Confluence / GitHub tokens)

Leads:
  /update-context     Add a lasting repo rule

Advanced: /help advanced — the step commands the agents use
Type /help <command> for details · /help flow for the chain.`;

const FLOW = `Agent mode:
  /qa <KEY> → /check → /verify-code → /ship        (then /qa report yes)

Review flow:
  author: /verify-code → fix → /ship
  reviewer: /pr-code-review → /re-review → /review-report
  author: /address-review (fix only after a yes)

Next-step chain (step commands):
  /generate-ui-tests | /generate-api-tests | /generate-regression
  /check → /verify-code → /ship
  /check fail → /check address → /check yes
Skip a test layer when this repo has no runner for it.`;

function commandFile(topic) {
  for (const dir of [path.join(KIT, 'commands'), path.join(KIT, 'code-review', 'cursor', 'commands')]) {
    const file = path.join(dir, `${topic}.md`);
    if (fs.existsSync(file)) return file;
  }
  return null;
}

function main() {
  const topic = process.argv[2];
  if (!topic || topic === '--help' || topic === '-h') {
    console.log(LIST);
    const notice = updateNotice();
    if (notice) {
      console.log(`
${notice}`);
    }
    process.exit(0);
  }
  if (topic === 'advanced') {
    console.log(ADVANCED);
    process.exit(0);
  }
  if (topic === 'flow') {
    console.log(FLOW);
    process.exit(0);
  }
  if (!/^[a-z0-9-]+$/i.test(topic)) {
    console.error(`Unknown help topic: ${topic}`);
    process.exit(1);
  }
  const file = commandFile(topic);
  if (!file) {
    console.error(`No kit command named /${topic}. Run /help for the list.`);
    process.exit(1);
  }
  const text = fs.readFileSync(file, 'utf8');
  const purpose = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('#') && !line.startsWith('---'))
    .slice(0, 4)
    .join(' ');
  console.log(`Purpose: ${purpose || '(see the command file)'}`);
  console.log(`Full doc: ${file.split(path.sep).join('/')}`);
  process.exit(0);
}

main();
