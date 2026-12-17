/**
 * PR description built from what is already on disk — the plan, the changed files, and the last script
 * runs (gate, review, tests, impact). Missing parts say "not run"; nothing is estimated. Used by
 * run-create-pr.mjs (/ship). docs/reports is not committed, so the useful parts are inlined.
 */
import fs from 'node:fs';
import path from 'node:path';
import { gitOut } from './git-host.mjs';
import { maskSecrets } from './run-qa-triage.mjs';
import { gitRef, isTestCaseKey, ticketKey } from './run-meta.mjs';

const TEST =
  /(^|\/)(tests?|__tests__|e2e|specs?|ui-tests|playwright|cypress)\/|\.(spec|test)\.[cm]?[jt]sx?$|_test\.(go|py)$|(^|\/)test_[^/]*\.py$|Tests?\.(java|cs)$/i;

function readJson(root, rel) {
  try {
    return JSON.parse(fs.readFileSync(path.join(root, rel), 'utf8'));
  } catch {
    return null;
  }
}

export function ticketFrom(branch) {
  return ticketKey(branch);
}

/** Numbered steps and OUT-of-scope rows from a plan file. */
export function planSummary(text) {
  const lines = String(text || '').split(/\r?\n/);
  const steps = lines
    .filter((l) => /^\s*\d+\.\s+\S/.test(l))
    .map((l) => l.trim())
    .slice(0, 8);
  const out = lines
    .filter((l) => /^\|/.test(l) && /\|\s*OUT\s*\|/i.test(l))
    .map((l) =>
      l
        .split('|')
        .map((c) => c.trim())
        .filter(Boolean)
        .filter((c) => !/^OUT$/i.test(c))
        .join(' — ')
    )
    .slice(0, 5);
  return { steps, out };
}

/**
 * Is a last-run result evidence for THIS change? Not when it came from another branch, has no branch
 * recorded (older kit), or any changed file was edited after it ran. Such results say "stale" or "not
 * verified", never "pass".
 */
export function provenance(root, rel, branch, changed) {
  const file = path.join(root, rel);
  const data = readJson(root, rel);
  if (!data) return { data: null, state: 'not run' };
  if (!data.branch) return { data, state: 'not verified — re-run /check' };
  if (branch && data.branch !== branch) return { data, state: `stale — ran on ${data.branch}` };
  let ranAt = 0;
  try {
    ranAt = fs.statSync(file).mtimeMs;
  } catch {
    /* missing */
  }
  const newer = changed.find((f) => {
    try {
      return fs.statSync(path.join(root, f)).mtimeMs > ranAt + 1000;
    } catch {
      return false;
    }
  });
  if (newer) return { data, state: `stale — ${newer} changed after it ran` };
  return { data, state: 'current' };
}

export function checksSummary(root, { branch = null, changed = [] } = {}) {
  const rows = [];
  const view = (rel, label, fmt) => {
    const p = provenance(root, rel, branch, changed);
    if (!p.data) return label ? rows.push([label, 'not run']) : null;
    return rows.push([label, p.state === 'current' ? fmt(p.data) : p.state]);
  };
  view('.cursor/last-run/quality-gate.json', 'Quality gate', (gate) => {
    const failed = (gate.rows || [])
      .filter((r) => r.result === 'fail')
      .map((r) => r.check || r.name)
      .filter(Boolean);
    return gate.code === 1 || failed.length ? `fail${failed.length ? ` (${failed.join(', ')})` : ''}` : 'pass';
  });
  view('.cursor/last-run/code-review-scan.json', 'Code review scan', (scan) =>
    scan.meta?.score
      ? `${scan.meta.score.total} / 100 (target ${scan.meta.score.target ?? 85}, unconfirmed hits) · ${scan.meta.mergeHint?.mergeRecommendation || '—'}`
      : 'not run'
  );
  if (readJson(root, '.cursor/last-run/tests.json')) {
    view(
      '.cursor/last-run/tests.json',
      'Tests',
      (t) => `${t.code === 0 ? 'pass' : 'fail'} · ${t.files?.length || 0} file(s)`
    );
  }
  const affected = readJson(root, '.cursor/last-run/affected.json');
  if (affected?.ran) {
    view(
      '.cursor/last-run/affected.json',
      'Affected existing tests',
      (a) => `${a.code === 0 ? 'pass' : 'fail'} · ${a.selected?.length || 0} selected`
    );
  }
  const impact = readJson(root, '.cursor/last-run/qa-impact.json');
  const shared = (impact?.rows || []).filter((r) => r.specs?.length && !/\.(spec|test)\./.test(r.file));
  if (shared.length) {
    view('.cursor/last-run/qa-impact.json', 'Test impact', () => {
      const order = { High: 0, Medium: 1, Low: 2 };
      const risk = shared.reduce((a, r) => (order[r.risk] < order[a] ? r.risk : a), 'Low');
      return `${risk} · ${new Set(shared.flatMap((r) => r.specs)).size} spec(s) use the changed files`;
    });
  }
  return rows;
}

/** Everything the PR will contain: branch commits since the base, plus pending (staged, unstaged, new) files. */
export function prFiles(base) {
  const mb = gitOut(['merge-base', 'HEAD', gitRef(base)]);
  const lines = (args) =>
    gitOut(args)
      .split(/\r?\n/)
      .map((x) => x.trim())
      .filter(Boolean);
  return [
    ...new Set([
      ...(mb ? lines(['diff', '--name-only', mb]) : lines(['diff', '--name-only', 'HEAD'])),
      ...lines(['ls-files', '--others', '--exclude-standard'])
    ])
  ].filter((f) => !/^(\.cursor|\.claude|\.github|docs\/reports)\//.test(f));
}

const TEMPLATES = [
  '.github/pull_request_template.md',
  '.github/PULL_REQUEST_TEMPLATE.md',
  'pull_request_template.md',
  'PULL_REQUEST_TEMPLATE.md',
  'docs/pull_request_template.md'
];

/**
 * The repo's own PR template, when it has one, filled where the kit knows the answer: the kit summary goes
 * under the first Summary / Description heading (or on top), and an empty `Jira ID:` / `Ticket:` line gets
 * the key. Every other section stays for the author to fill.
 */
export function withTemplate(root, body, ticket) {
  const rel = TEMPLATES.find((f) => fs.existsSync(path.join(root, f)));
  if (!rel) return body;
  let t = fs.readFileSync(path.join(root, rel), 'utf8').replace(/\r\n/g, '\n');
  if (ticket) t = t.replace(/^(\s*(?:Jira(?: ID| issue| key)?|Ticket)\s*:)[ \t]*$/im, `$1 ${ticket}`);
  const lines = t.split('\n');
  const at = lines.findIndex((l) => /^#{1,3}\s*(summary|description|what (?:changed|does)|changes)\b/i.test(l));
  if (at < 0) return `${body}\n\n---\n\n${t.trim()}\n`;
  let i = at + 1;
  while (i < lines.length && (!lines[i].trim() || /^\s*<!--[\s\S]*-->\s*$/.test(lines[i]))) i++;
  lines.splice(i, 0, body, '');
  return lines.join('\n');
}

export function buildPrBody({
  root = process.cwd(),
  base = 'master',
  branch = gitOut(['branch', '--show-current']),
  jiraHost = process.env.JIRA_HOST || ''
} = {}) {
  const ticket = ticketFrom(branch);
  const lines = [];
  if (ticket) {
    lines.push(
      `**Ticket:** ${jiraHost && !isTestCaseKey(ticket) ? `[${ticket}](${jiraHost.replace(/\/$/, '')}/browse/${ticket})` : ticket}`,
      ''
    );
  }
  const planFile = ticket ? path.join(root, 'docs', 'reports', `${ticket}-plan.md`) : null;
  const plan = planFile && fs.existsSync(planFile) ? planSummary(fs.readFileSync(planFile, 'utf8')) : null;
  if (plan && plan.steps.length) lines.push('## What changed', '', ...plan.steps, '');
  if (plan && plan.out.length) lines.push('**Out of scope:** ' + plan.out.join('; '), '');
  const files = prFiles(base);
  if (files.length) {
    const tests = files.filter((f) => TEST.test(f));
    const code = files.filter((f) => !TEST.test(f));
    lines.push(`## Files (${files.length})`, '');
    if (code.length) {
      lines.push(
        `Code: ${code
          .slice(0, 15)
          .map((f) => `\`${f}\``)
          .join(', ')}${code.length > 15 ? ` and ${code.length - 15} more` : ''}`
      );
    }
    if (tests.length) {
      lines.push(
        `Tests: ${tests
          .slice(0, 10)
          .map((f) => `\`${f}\``)
          .join(', ')}${tests.length > 10 ? ` and ${tests.length - 10} more` : ''}`
      );
    }
    lines.push('');
  }
  lines.push(
    '## Checks (local script runs)',
    '',
    '| Check | Result |',
    '|---|---|',
    ...checksSummary(root, { branch, changed: files }).map(([k, v]) => `| ${k} | ${v} |`),
    ''
  );
  lines.push('_Opened by the AI kit. Results come from local scripts, not CI. A person reviews and merges._');
  return maskSecrets(withTemplate(root, lines.join('\n'), ticket));
}
