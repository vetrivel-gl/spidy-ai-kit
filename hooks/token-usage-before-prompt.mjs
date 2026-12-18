#!/usr/bin/env node
/**
 * beforeSubmitPrompt —
 * 1) Stamp slash command for token-usage log
 * 2) Block bare terminal-only commands so Cursor does NOT call the model
 *    (avoids 100k–300k history tax). User runs the script in the IDE terminal.
 *
 * Bare command prints the terminal line (copy-paste). `yes` runs that script
 * here and does not call the model. The model starts only for `address`
 * after a failure, and only when the user asks.
 *
 * Test commands stay on the model for writing. `/generate-ui-tests yes`
 * still writes tests. `/generate-ui-tests run` prints the runner.
 * `/generate-ui-tests run yes` runs it.
 */
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { detectSlashCommand, readCurrent, readStdinJson, writeCurrent, writeStdoutJson } from './token-usage-lib.mjs';

/** Kit root (~/.ai-kit): hooks/ and scripts/ sit side by side. Scripts run with the repo as cwd. */
export const KIT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** Writing tests needs the model. Running them does not. */
const TEST_RUN = new Set(['/generate-ui-tests']);

const TEST_RUN_ARGS = ['scripts/run-tests.mjs'];
const RUN_CONFIRM = /^(yes|y|run it|yes run|go ahead and run|retry)$/i;
const COMMIT_CHOICES = {
  commit: {
    show: ['scripts/run-commit.mjs'],
    run: ['scripts/run-commit.mjs', '--apply']
  },
  push: {
    show: ['scripts/run-push.mjs'],
    run: ['scripts/run-push.mjs', '--apply']
  },
  pr: {
    show: ['scripts/run-create-pr.mjs'],
    run: ['scripts/run-create-pr.mjs', '--apply']
  }
};
/** Preview on the bare command. `yes` runs the apply args. Help and reports have no apply flag. */
const SCRIPT_COMMANDS = {
  '/doctor': {
    show: ['scripts/run-doctor.mjs'],
    run: ['scripts/run-doctor.mjs']
  },
  '/setup-integrations': {
    show: ['scripts/setup-integrations.mjs', '--help'],
    run: ['scripts/setup-integrations.mjs', '--all', '--interactive', '--verify']
  },
  '/help': {
    show: ['scripts/run-help.mjs'],
    run: ['scripts/run-help.mjs']
  },
  '/kit-help': {
    show: ['scripts/run-help.mjs'],
    run: ['scripts/run-help.mjs']
  },
  '/check': {
    show: ['scripts/run-check.mjs'],
    run: ['scripts/run-check.mjs', '--apply']
  }
};

/** `/setup <word>` is a short name for the setup and sync commands. */
const SETUP_MAP = {
  integrations: '/setup-integrations'
};
const SETUP_MENU = [
  'No model turn.',
  '',
  'What should /setup do?',
  '  /setup integrations   Jira, Confluence, GitHub tokens in ~/.ai-kit/',
  '',
  'Add `yes` to run it: `/setup integrations yes`.'
].join('\n');

function remainder(prompt, command) {
  return String(prompt || '')
    .trim()
    .replace(new RegExp(`^/?${command.slice(1)}\\b`, 'i'), '')
    .trim();
}

function helpTopic(rest) {
  if (!rest || RUN_CONFIRM.test(rest) || /^address\b/i.test(rest) || /^done\b/i.test(rest)) return [];
  const topic = rest.split(/\s+/)[0];
  if (!/^[a-z0-9-]+$/i.test(topic)) return [];
  return [topic];
}

function scriptArgsFor(command, mode, prompt) {
  if (TEST_RUN.has(command)) return TEST_RUN_ARGS;
  const spec = SCRIPT_COMMANDS[command];
  if (!spec) return null;
  const args = [...(mode === 'run' ? spec.run : spec.show)];
  const rest = remainder(prompt, command);
  if (command === '/help' || command === '/kit-help') args.push(...helpTopic(rest));
  if (command === '/check' && mode === 'run' && /(continue anyway|waive)/i.test(rest)) args.push('--waive-gate');
  return args;
}

function scriptCommandAction(prompt, command) {
  if (!command || !SCRIPT_COMMANDS[command]) return null;
  const rest = remainder(prompt, command);
  if (/^address\b/i.test(rest)) return 'address';
  if (command === '/check' && /(continue anyway|waive)/i.test(rest)) return 'run';
  if (RUN_CONFIRM.test(rest) || /(?:^|\s)(yes|y|run it|yes run|go ahead and run|retry)$/i.test(rest.trim())) {
    return 'run';
  }
  if (/^done\b/i.test(rest)) return 'paste';
  return 'show';
}

function testRunAction(prompt, command) {
  if (!command || !TEST_RUN.has(command)) return null;
  const rest = remainder(prompt, command);
  if (/^address\b/i.test(rest)) return 'address';
  if (/^(run it|run yes|yes run|execute yes|execute it|retry|run retry)$/i.test(rest)) return 'run';
  if (/^(run|execute)(\s+tests)?$/i.test(rest)) return 'show';
  return 'allow';
}

/**
 * Wrap a single command in a real fenced code block (```) so the chat UI renders
 * a monospace block with a Copy button. Plain indented text has no Copy button and
 * invites manual retyping — which is exactly how a stray leading character (e.g. a
 * copied ">" prompt glyph) ends up pasted into the user's shell and breaks the paste
 * (PowerShell: "The term '>' is not recognized..."). Copying the fenced block's exact
 * bytes avoids that class of error entirely.
 */
function fence(line) {
  return ['```', line, '```'];
}

function showMessage(command, prompt) {
  const showLine = `node ${scriptArgsFor(command, 'show', prompt).join(' ')}`;
  const runLine = `node ${scriptArgsFor(command, 'run', prompt).join(' ')}`;
  if (TEST_RUN.has(command)) {
    return [
      'No model turn.',
      '',
      'Copy and run this in the IDE terminal (repo root):',
      '',
      ...fence(showLine),
      '',
      `Or reply \`${command} run yes\` and this hook runs that same script.`,
      `Writing tests is unchanged — \`${command}\` with no \`run\` still starts the Agent.`,
      `If the run fails, reply \`${command} address\` to have the agent look. It will preview fixes and wait before editing.`
    ].join('\n');
  }
  const lines = ['No model turn.', '', 'Copy and run this in the IDE terminal (repo root):', '', ...fence(showLine)];
  if (runLine === showLine) {
    lines.push('', `Or reply \`${command} yes\` and this hook runs that same script.`);
  } else {
    lines.push('', `Or reply \`${command} yes\` and this hook runs:`, '', ...fence(runLine));
  }
  lines.push(
    '',
    `If it fails, reply \`${command} address\` to have the agent look. It will preview fixes and wait before editing.`
  );
  return lines.join('\n');
}

function pasteMessage(command) {
  return [
    'No model turn.',
    '',
    'Pasted output stays in the terminal record.',
    `If the script failed, reply \`${command} address\` to have the agent look. It will preview fixes and wait before editing.`
  ].join('\n');
}

function words(rest) {
  return String(rest || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
}

/** `/qa affected`, `/qa cd`, `/qa report` are scripts. Every other `/qa` (including `/qa <KEY> regression`) reaches the model. */
function classifyQa(prompt, command) {
  const parts = words(remainder(prompt, command));
  const head = (parts[0] || '').toLowerCase();
  const apply = parts.some((p) => RUN_CONFIRM.test(p));
  if (parts.some((p) => /^address$/i.test(p))) return { continue: true, command, action: 'address' };
  if (head === 'affected') {
    const args = ['scripts/select-affected-tests.mjs'];
    if (parts.some((p) => /^full$/i.test(p))) args.push('--full');
    const area = parts.find((p) => /^(api|ui|unit)$/i.test(p));
    if (area) args.push('--area', area.toLowerCase());
    if (apply) args.push('--apply');
    return {
      continue: false,
      command,
      action: 'run',
      scriptArgs: args,
      next: apply ? null : 'Preview only. Reply `/qa affected yes` to run the selected tests.'
    };
  }
  if (head === 'cd') {
    const args = ['scripts/run-cd-tests.mjs'];
    const url = parts.find((p) => /^https?:\/\//i.test(p));
    if (/^stage$/i.test(parts[1] || '')) args.push('--stage');
    else if (apply && url) {
      args.push('--apply', '--env', url);
      for (const p of parts.slice(1)) {
        if (p === url || RUN_CONFIRM.test(p)) continue;
        args.push('--suite', p);
      }
    }
    const next =
      args.length === 1
        ? 'Preview only. Reply `/qa cd <test-env-url> yes` to run the default suites against a test environment.'
        : null;
    return { continue: false, command, action: 'run', scriptArgs: args, next };
  }
  if (head === 'triage') {
    // Reading a report changes nothing, so it runs straight away (no `yes` needed).
    const args = ['scripts/run-qa-triage.mjs', ...parts.slice(1).filter((p) => !RUN_CONFIRM.test(p))];
    return { continue: false, command, action: 'run', scriptArgs: args, next: null };
  }
  if (head === 'rerun') {
    // Re-running tests touches the test site, so bare = preview, `yes` = run.
    const rest = parts.slice(1).filter((p) => !RUN_CONFIRM.test(p));
    const args = ['scripts/run-qa-rerun.mjs'];
    if (/^group$/i.test(rest[0] || '') && /^\d+$/.test(rest[1] || '')) {
      args.push('--group', rest[1]);
      rest.splice(0, 2);
    } else if (/^\d+$/.test(rest[0] || '')) {
      args.push('--group', rest[0]);
      rest.splice(0, 1);
    }
    const times = rest.findIndex((p) => /^(?:x|times=)?\d+x?$/i.test(p) && /x|times/i.test(p));
    if (times >= 0) args.push('--times', rest.splice(times, 1)[0].replace(/\D/g, ''));
    const url = rest.findIndex((p) => /^https?:\/\//i.test(p));
    if (url >= 0) args.push('--target', rest.splice(url, 1)[0]);
    const envWord = rest.findIndex((p) => /^env=\S+$/i.test(p));
    if (envWord >= 0) args.push('--env', rest.splice(envWord, 1)[0].slice(4));
    const dir = rest.findIndex((p) => /^--dir$/i.test(p));
    if (dir >= 0) args.push('--dir', ...rest.splice(dir, 2).slice(1));
    if (!args.includes('--group') && rest.length) args.push('--test', rest.join(' ').replace(/^["']|["']$/g, ''));
    if (apply) args.push('--apply');
    return {
      continue: false,
      command,
      action: 'run',
      scriptArgs: args,
      next: apply ? null : 'Preview only. Reply `/qa rerun … yes` to re-run with no retries.'
    };
  }
  const READ_ONLY = {
    history: 'run-qa-history.mjs',
    locators: 'run-qa-locators.mjs',
    coverage: 'run-qa-coverage.mjs',
    defects: 'run-qa-defects.mjs',
    context: 'run-context.mjs',
    rules: 'check-rules.mjs'
  };
  if (READ_ONLY[head]) {
    const args = [`scripts/${READ_ONLY[head]}`, ...parts.slice(1).filter((p) => !RUN_CONFIRM.test(p))];
    return { continue: false, command, action: 'run', scriptArgs: args, next: null };
  }
  if (head === 'preflight') {
    const args = ['scripts/run-qa-preflight.mjs', ...parts.slice(1).filter((p) => !RUN_CONFIRM.test(p))];
    return { continue: false, command, action: 'run', scriptArgs: args, next: null };
  }
  if (head === 'impact') {
    const args = ['scripts/run-qa-impact.mjs', ...parts.slice(1).filter((p) => !RUN_CONFIRM.test(p))];
    return { continue: false, command, action: 'run', scriptArgs: args, next: null };
  }
  if (head === 'report') {
    const args = ['scripts/run-qa-report.mjs'];
    if (apply) args.push('--pdf');
    return {
      continue: false,
      command,
      action: 'run',
      scriptArgs: args,
      next: apply ? null : 'Reply `/qa report yes` to write the PDF.'
    };
  }
  return { continue: true, command, action: 'allow' };
}

/** Pure decision used by the hook and by tests. Does not read stdin or run scripts. */
/**
 * Exact plain phrases for script commands. A match behaves like the bare slash command:
 * the hook shows the script and waits for `<command> yes` — no model turn, nothing runs yet.
 * Anything not on this list goes to the model as before.
 */
const PLAIN_PHRASES = new Map([
  ...[
    'check',
    'check it',
    'check my changes',
    'check my code',
    'run the checks',
    'run checks',
    'lint and test',
    'review my changes',
    'review it'
  ].map((p) => [p, '/check']),
  ...[
    'ship',
    'ship it',
    'raise the pr',
    'raise a pr',
    'create the pr',
    'create a pr',
    'open the pr',
    'open a pr',
    'commit and push'
  ].map((p) => [p, '/ship']),
  ...['run affected tests', 'run the affected tests', 'affected tests'].map((p) => [p, '/qa affected']),
  ...['qa report', 'make the qa report', 'create the qa report'].map((p) => [p, '/qa report']),
  ...[
    'triage',
    'triage the failures',
    'triage failures',
    'triage the run',
    'group the failures',
    'rank the failures',
    'analyse the failures',
    'analyze the failures',
    'which failures first'
  ].map((p) => [p, '/qa triage']),
  ...[
    'pr comments',
    'review comments',
    'show pr comments',
    'show review comments',
    'fetch review comments',
    'get review comments'
  ].map((p) => [p, '/ship comments']),
  ...['qa history', 'show the trend', 'show flaky tests', 'which tests are flaky', 'flaky tests'].map((p) => [
    p,
    '/qa history'
  ]),
  ...['check locators', 'locator health', 'find fragile locators', 'which locators are fragile'].map((p) => [
    p,
    '/qa locators'
  ]),
  ...['automation coverage', 'which test cases are automated', 'what is automated'].map((p) => [p, '/qa coverage']),
  ...['preflight', 'check prerequisites', 'check the prerequisites', 'check test setup', 'is the test setup ready'].map(
    (p) => [p, '/qa preflight']
  ),
  ...['impact', 'check impact', 'impact check', 'what does this change affect', 'which specs use this'].map((p) => [
    p,
    '/qa impact'
  ]),
  ...['kit help', 'show commands', 'list commands'].map((p) => [p, '/help'])
]);

export function plainPhraseCommand(prompt) {
  const text = String(prompt || '')
    .toLowerCase()
    .replace(/[.!?\s]+$/g, '')
    .replace(/^(please|pls|can you|could you)\s+/, '')
    .replace(/\s+please$/, '')
    .replace(/\s+/g, ' ')
    .trim();
  return PLAIN_PHRASES.get(text) || null;
}

export function classifyPrompt(prompt, last = null) {
  // Bare `retry`: repeat exactly the last script prompt (a preview stays a preview). Otherwise the model handles it.
  if (/^\s*retry\s*$/i.test(String(prompt || ''))) {
    const again = last?.retry_prompt ? classifyPrompt(last.retry_prompt) : null;
    if (again && !again.continue) return { ...again, retry: true };
    return { continue: true, command: last?.command || null, action: 'allow' };
  }
  const phrase = plainPhraseCommand(prompt);
  if (phrase) return { ...classifyPrompt(phrase), plainPhrase: true, resolvedPrompt: phrase };
  const command = detectSlashCommand(prompt);
  if (command === '/qa') return classifyQa(prompt, command);
  if (command === '/setup') {
    const [sub, ...others] = words(remainder(prompt, command));
    const target = SETUP_MAP[String(sub || '').toLowerCase()];
    if (!target) return { continue: false, command, action: 'ask', user_message: SETUP_MENU };
    return { ...classifyPrompt(`${target} ${others.join(' ')}`.trim()), command: target };
  }
  if (command === '/ship') {
    const rest = remainder(prompt, command);
    if (/^comments\b/i.test(rest)) {
      const pr = rest.match(/\b(\d+)\b/);
      return {
        continue: false,
        command,
        action: 'run',
        scriptArgs: ['scripts/run-pr-comments.mjs', ...(pr ? ['--pr', pr[1]] : [])],
        next: null
      };
    }
    if (/^address\b/i.test(rest)) return { continue: true, command, action: 'address' };
    if (words(rest).some((p) => RUN_CONFIRM.test(p))) {
      return {
        continue: false,
        command,
        action: 'sequence',
        scriptArgsList: ['commit', 'push', 'pr'].map((step) => [...COMMIT_CHOICES[step].run])
      };
    }
    // Preview both the commit and the PR (title + description) before anything is approved.
    return {
      continue: false,
      command,
      action: 'sequence',
      preview: true,
      scriptArgsList: [[...COMMIT_CHOICES.commit.show], ['scripts/run-create-pr.mjs']],
      done: 'Preview only. Reply `/ship yes` to commit, push, and open the PR. It never merges.'
    };
  }
  const action = scriptCommandAction(prompt, command) || testRunAction(prompt, command) || 'allow';
  if (action === 'allow' || action === 'address') {
    return { continue: true, command, action };
  }
  if (action === 'run' || action === 'preview') {
    return {
      continue: false,
      command,
      action: 'run',
      scriptArgs: scriptArgsFor(command, action === 'run' ? 'run' : 'show', prompt),
      user_message: showMessage(command, prompt)
    };
  }
  if (action === 'paste') {
    return { continue: false, command, action: 'paste', user_message: pasteMessage(command) };
  }
  return { continue: false, command, action: 'show', user_message: showMessage(command, prompt) };
}

function clip(text, max = 6000) {
  const value = String(text || '').trim();
  if (!value) return '(no output)';
  if (value.length <= max) return value;
  return `${value.slice(0, max)}\n… (truncated ${value.length - max} chars)`;
}

export function formatScriptResult(command, scriptArgs, result, nextOverride) {
  const line = `node ${scriptArgs.join(' ')}`;
  const passed = result.code === 0;
  const scriptHasNext = (command === '/check' || command === '/qa') && /(Next:|Reply `)/.test(result.out);
  const next = scriptHasNext
    ? ''
    : !passed
      ? `Failed. Reply \`${command} address\` if you want the agent to look. It will preview fixes and wait before editing.`
      : nextOverride || 'Passed. No model turn.';
  const parts = [`${passed ? 'Passed' : 'Failed'} — \`${line}\``, '', clip(result.out)];
  if (next) parts.push('', next);
  return parts.join('\n');
}

export function runScript(scriptArgs) {
  const resolved = scriptArgs.map((a, i) => (i === 0 && a.startsWith('scripts/') ? path.join(KIT_ROOT, a) : a));
  const result = spawnSync(process.execPath, resolved, {
    cwd: process.cwd(),
    encoding: 'utf8',
    timeout: 600_000,
    maxBuffer: 8 * 1024 * 1024
  });
  return {
    code: result.status === null ? 1 : result.status,
    out: `${result.stdout || ''}${result.stderr || ''}${result.error ? `\n${result.error.message}` : ''}`
  };
}

/**
 * State saved after a prompt, used by token attribution and by `retry`.
 * Resolve first, then save. `retry` itself never changes the state. A prompt the hook does not
 * answer keeps the command (its tokens still belong to it) but clears `retry_prompt`.
 */
export function nextCurrent(prev, decision, prompt, meta = {}) {
  if (decision.retry) return null;
  const scripted = !decision.continue && decision.command;
  return {
    command: decision.command || prev?.command || null,
    retry_prompt: scripted && !isInteractive(decision) ? decision.resolvedPrompt || String(prompt).trim() : null,
    stamped_at: new Date().toISOString(),
    prompt_preview: String(prompt).slice(0, 120),
    ...meta
  };
}

/** Interactive scripts need a keyboard; a hook has none. */
function isInteractive(decision) {
  return decision.action === 'run' && (decision.scriptArgs || []).includes('--interactive');
}

/** Runs the scripts a blocked decision needs and returns the chat message. Shared with the Claude / Copilot hook. */
export function resolveBlocked(decision, run = runScript) {
  if (isInteractive(decision)) {
    return [
      'Interactive setup asks questions, so it must run in your terminal (repo root):',
      '',
      ...fence(`node ${decision.scriptArgs.join(' ')}`),
      '',
      `Afterwards check it with \`${decision.command} verify yes\`.`
    ].join('\n');
  }
  if (decision.action === 'sequence') {
    const chunks = [];
    let failed = false;
    for (const args of decision.scriptArgsList) {
      const result = run(args);
      chunks.push(formatScriptResult(decision.command, args, result));
      if (result.code !== 0) {
        failed = true;
        break;
      }
    }
    if (!failed) chunks.push(decision.done || 'Commit, push, and PR finished.');
    return chunks.join('\n\n');
  }
  if (decision.action === 'run') {
    const result = run(decision.scriptArgs);
    return formatScriptResult(decision.command, decision.scriptArgs, result, decision.next);
  }
  return decision.user_message;
}

function runningAsScript() {
  const entry = process.argv[1];
  if (!entry) return false;
  return path.resolve(fileURLToPath(import.meta.url)) === path.resolve(entry);
}

function main() {
  try {
    const payload = readStdinJson();
    const prompt = payload.prompt || '';
    const prev = readCurrent();
    const decision = classifyPrompt(prompt, prev);
    const state = nextCurrent(prev, decision, prompt, {
      conversation_id: payload.conversation_id || payload.session_id || null,
      generation_id: payload.generation_id || null,
      host: 'cursor'
    });
    if (state) writeCurrent(state);

    if (!decision.continue) {
      const user_message = resolveBlocked(decision);
      writeStdoutJson({
        continue: false,
        user_message
      });
      process.exit(0);
    }
  } catch {
    // fail open
  }

  writeStdoutJson({ continue: true });
}

if (runningAsScript()) main();
