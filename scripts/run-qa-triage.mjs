#!/usr/bin/env node
/**
 * /qa triage — group and rank failed tests from a run report. No model.
 *
 *   node <ai-kit>/scripts/run-qa-triage.mjs                    find the newest report in the usual places
 *   node <ai-kit>/scripts/run-qa-triage.mjs <report>           Playwright JSON, JUnit XML, or CSV
 *   node <ai-kit>/scripts/run-qa-triage.mjs <report> --top 10  show more groups (default 8)
 *
 * Reports: Playwright `--reporter=json` (results.json), JUnit XML, or a CSV with columns like
 * module / test / status / error (Excel: Save As CSV). Error text is cleaned (colour codes, call logs,
 * DOM dumps removed) so only the message, locator and failing line are kept — the part the model needs.
 *
 * Writes .cursor/last-run/qa-triage.json (read by /qa fix) and docs/reports/qa-triage.md.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { lastRunDir } from './lib/last-run.mjs';

const CANDIDATES = [
  'test-results/results.json',
  'playwright-report/results.json',
  'results.json',
  'report.json',
  'test-results/junit.xml',
  'junit.xml',
  'test-results/results.xml',
  'results.xml'
];
const REPORT_DIRS = ['test-results', 'playwright-report', 'reports', 'report', 'docs/reports'];

export function parseArgs(argv) {
  const opts = { file: null, top: 8, help: false };
  for (let i = 2; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--top') opts.top = Math.max(1, Number(argv[++i]) || 8);
    else if (a === '--help' || a === '-h') opts.help = true;
    else if (!a.startsWith('--')) opts.file = a;
  }
  return opts;
}

/** True when a file looks like a run report: Playwright JSON (`"suites"`), JUnit XML (`<testsuite`), or CSV. */
export function looksLikeReport(file) {
  if (/\.csv$/i.test(file)) return true;
  let head = '';
  try {
    const fd = fs.openSync(file, 'r');
    const buf = Buffer.alloc(65536);
    head = buf.subarray(0, fs.readSync(fd, buf, 0, buf.length, 0)).toString('utf8');
    fs.closeSync(fd);
  } catch {
    return false;
  }
  return /\.xml$/i.test(file) ? /<testsuites?\b/.test(head) : /"suites"\s*:/.test(head);
}

const NOT_REPORT = /history|qa-triage|last-run|trace|summary|\.last-run/i;
const SKIP_SUB = new Set([
  'data',
  'trace',
  'traces',
  'attachments',
  'screenshots',
  'videos',
  'blob-report',
  'node_modules'
]);

/** Report files in a folder and its sub-folders (two levels), skipping histories and attachments. */
function reportFiles(dir, depth = 2) {
  const out = [];
  let entries = [];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const e of entries) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (depth > 0 && !SKIP_SUB.has(e.name) && !e.name.startsWith('.')) out.push(...reportFiles(full, depth - 1));
    } else if (e.isFile() && /\.(json|xml|csv)$/i.test(e.name) && !NOT_REPORT.test(e.name)) out.push(full);
  }
  return out;
}

/** Newest report among the known locations and the report folders, so an old file never wins. */
export function findReport(root = process.cwd()) {
  let best = null;
  const consider = (abs) => {
    const t = fs.statSync(abs).mtimeMs;
    if ((!best || t > best.t) && looksLikeReport(abs)) best = { rel: path.relative(root, abs), t };
  };
  for (const rel of CANDIDATES) {
    const abs = path.join(root, rel);
    if (fs.existsSync(abs) && fs.statSync(abs).isFile()) consider(abs);
  }
  for (const dir of REPORT_DIRS) for (const f of reportFiles(path.join(root, dir))) consider(f);
  return best ? best.rel : null;
}

// ---------- cleaning ----------

/** Mask secrets that copied errors often carry: tokens, cookies, keys, passwords, user:pass in URLs. */
export function maskSecrets(text) {
  return String(text || '')
    .replace(/(Bearer|Basic|Token)\s+[A-Za-z0-9._~+/=-]{8,}/gi, '$1 [MASKED]')
    .replace(/\b(?:ghp|gho|ghu|ghs|github_pat)_[A-Za-z0-9_]{10,}/g, '[MASKED]')
    .replace(/\b(?:ATATT|BBDC-|xox[abprs]-)[A-Za-z0-9_\-=]{8,}/g, '[MASKED]')
    .replace(/\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{5,}/g, '[MASKED-JWT]')
    .replace(/(https?:\/\/)[^\s/:@]+:[^\s/@]+@/gi, '$1[MASKED]@')
    .replace(
      /([?&](?:token|access_token|api[_-]?key|key|sig|signature|password|pwd|secret|code)=)[^&\s'"]+/gi,
      '$1[MASKED]'
    )
    .replace(
      /\b(password|passwd|pwd|secret|api[_-]?key|token|cookie|set-cookie|authorization)(["']?\s*[:=]\s*["']?)[^\s"',;]{4,}/gi,
      '$1$2[MASKED]'
    );
}

export function cleanError(text) {
  let t = maskSecrets(
    String(text || '')
      // eslint-disable-next-line no-control-regex -- strips ANSI colour codes on purpose
      .replace(/\x1b\[[0-9;]*m/g, '')
      .replace(/\r\n/g, '\n')
  );
  t = t.split(/\n\s*(Call log:|=+ logs =+|Page snapshot:|- (?:waiting|locator resolved))/)[0];
  const lines = t
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !/^\s*at\s/.test(l) && !/^<[a-z!/]/i.test(l) && !/^\d+\s*\|/.test(l) && !/^[|>^\s-]+$/.test(l));
  return lines
    .slice(0, 4)
    .map((l) => (l.length > 240 ? `${l.slice(0, 237)}...` : l))
    .join(' · ');
}

export function locatorOf(text) {
  const t = maskSecrets(text);
  const m = t.match(/(getBy[A-Z]\w*\((?:[^()]|\([^()]*\))*\)|locator\((['"`])(?:(?!\2).)*\2\)|\$\((['"`]).*?\3\))/);
  if (m) return m[1].slice(0, 160);
  const w = t.match(/waiting for (?:locator\()?(['"`])?([^\n'"`)]{3,120})/i);
  return w ? w[2].trim() : null;
}

/** First stack frame in the repo (not node_modules) → "path:line". Prefer a page object over the spec. */
export function whereOf(stack, root = '') {
  const frames = [...String(stack || '').matchAll(/\(?((?:[A-Za-z]:)?[^\s():]+\.[cm]?[jt]sx?):(\d+):\d+\)?/g)]
    .map((m) => ({ file: m[1].replace(/\\/g, '/'), line: m[2] }))
    .filter((f) => !/node_modules|playwright-core|@playwright/.test(f.file));
  if (!frames.length) return null;
  const rel = (f) => (root && f.file.startsWith(root.replace(/\\/g, '/')) ? f.file.slice(root.length + 1) : f.file);
  const pageObject = frames.find(
    (f) => /page|pom|objects?|components?|helpers?/i.test(f.file) && !/\.(spec|test)\./.test(f.file)
  );
  const f = pageObject || frames[0];
  return `${rel(f)}:${f.line}`;
}

/**
 * Failure type, from the error text only. Test-side fixes: `locator / UI change`, `config / test data`,
 * `auth / session`, `timing`. `assertion — possible defect` may be a real product bug (a person decides);
 * `network / API` and `environment` are not test-code fixes; `flaky` is not a real failure; `unknown` means
 * the text was not enough — nothing is forced. Add a type by adding a row to KINDS.
 */
export const KINDS = [
  [
    'environment',
    /net::ERR_(?:CONNECTION|NAME|INTERNET|ADDRESS)|ECONNREFUSED|ENOTFOUND|EAI_AGAIN|socket hang up|Target (?:page|closed)|browser has been closed|Browser closed/i
  ],
  [
    'auth / session',
    /\b40[13]\b|not authori[sz]ed|unauthori[sz]ed|forbidden|permission denied|access denied|session (?:expired|timed out)|log ?in (?:failed|required)|storageState|redirected to (?:the )?login/i
  ],
  [
    'network / API',
    /\b50[0-4]\b|\b4(?:0[0458]|09|22|29)\b(?=[^\n]*(?:status|response|request|api))|request (?:failed|timed out)|fetch failed|apiRequestContext|ERR_HTTP|net::ERR_/i
  ],
  [
    'config / test data',
    /required|mandatory|already exists|duplicate|not configured|no data|no rows|no records|not found in (?:list|grid|table)|invalid (?:data|value|input)/i
  ],
  [
    'locator / UI change',
    /strict mode violation|element\(s\) not found|resolved to 0 elements|not attached|detached|waiting for (?:locator|getBy|selector)|locator\.[a-z]+: Timeout|No node found|Unable to locate|element is not (?:visible|enabled|editable)|intercepts pointer events/i
  ],
  [
    'assertion — possible defect',
    /Expected[\s\S]*Received|toHave(?:Text|Value|Count|URL|Title|Attribute)|toEqual|toBe\(|toContain|toMatch/i
  ],
  ['timing', /Timeout \d+ms exceeded|timed out/i]
];
export const TEST_SIDE = new Set(['locator / UI change', 'config / test data', 'auth / session', 'timing']);

export function kindOf(text, flaky = false) {
  if (flaky) return 'flaky';
  const t = String(text || '');
  for (const [kind, re] of KINDS) if (re.test(t)) return kind;
  return 'unknown';
}

export function signatureOf(f) {
  const msg = String(f.error || '')
    .replace(/\d{4}-\d\d-\d\dT[\d:.]+Z?/g, '<time>')
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '<id>')
    .replace(/\d+/g, 'N')
    .slice(0, 160);
  return [f.kind, f.locator || '', f.where || '', f.locator ? '' : msg].join(' | ');
}

// ---------- parsers ----------

function moduleOf(file, fallback) {
  const parts = String(file || '')
    .replace(/\\/g, '/')
    .split('/')
    .filter(Boolean);
  const i = parts.findLastIndex((p) => /^(tests?|e2e|specs?|ui-tests|playwright)$/i.test(p));
  const after = i >= 0 ? parts.slice(i + 1, -1) : parts.slice(0, -1);
  return after[0] || fallback || 'root';
}

export function fromPlaywrightJson(data, _root = '') {
  const out = [];
  const walk = (suite, trail) => {
    for (const spec of suite.specs || []) {
      for (const test of spec.tests || []) {
        const results = test.results || [];
        const { status } = test; // expected | unexpected | flaky | skipped
        const failed =
          results.find((r) => r.status !== 'passed' && r.status !== 'skipped') || results[results.length - 1] || {};
        const err = failed.error || (failed.errors || [])[0] || {};
        const text = [err.message, err.value].filter(Boolean).join('\n');
        const att = failed.attachments || [];
        const trace = att.find((a) => a.name === 'trace')?.path || null;
        // Playwright saves a page snapshot (ARIA tree) for a failed test — the best evidence for a new locator.
        const context =
          att.find((a) => a.name === 'error-context' || /error-context\.md$/.test(a.path || ''))?.path || null;
        const screenshot = att.find((a) => a.name === 'screenshot' || /\.png$/.test(a.path || ''))?.path || null;
        out.push({
          title: [...trail, spec.title].filter(Boolean).join(' › '),
          file: spec.file || suite.file || '',
          line: spec.line || null,
          module: moduleOf(spec.file || suite.file, trail[0]),
          project: test.projectName || '',
          status:
            status === 'expected'
              ? 'passed'
              : status === 'flaky'
                ? 'flaky'
                : status === 'skipped'
                  ? 'skipped'
                  : 'failed',
          rawError: `${text}\n${err.stack || ''}`,
          stack: err.stack || '',
          trace,
          context,
          screenshot
        });
      }
    }
    for (const child of suite.suites || []) {
      walk(child, [...trail, child.title && !/\.[jt]sx?$/.test(child.title) ? child.title : '']);
    }
  };
  for (const s of data.suites || []) walk(s, []);
  return out;
}

function xmlDecode(s) {
  return String(s || '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#10;/g, '\n')
    .replace(/&amp;/g, '&');
}

export function fromJunit(xml) {
  const out = [];
  const re = /<testcase\b([^>]*?)(?:\/>|>([\s\S]*?)<\/testcase>)/g;
  let m;
  while ((m = re.exec(xml))) {
    const attrs = Object.fromEntries([...m[1].matchAll(/(\w+)="([^"]*)"/g)].map((a) => [a[1], xmlDecode(a[2])]));
    const body = m[2] || '';
    const fail = body.match(/<(failure|error)\b([^>]*)>([\s\S]*?)<\/\1>|<(failure|error)\b([^>]*)\/>/);
    const skipped = /<skipped\b/.test(body);
    const msgAttr = fail ? (fail[2] || fail[5] || '').match(/message="([^"]*)"/) : null;
    const text = fail
      ? xmlDecode(`${msgAttr ? msgAttr[1] : ''}\n${(fail[3] || '').replace(/<!\[CDATA\[|\]\]>/g, '')}`)
      : '';
    out.push({
      title: attrs.name || '',
      file: attrs.file || attrs.classname || '',
      line: null,
      module: moduleOf(attrs.file || '', attrs.classname),
      project: '',
      status: fail ? 'failed' : skipped ? 'skipped' : 'passed',
      rawError: text,
      stack: text,
      trace: null
    });
  }
  return out;
}

/** The one delimiter a CSV uses (comma, semicolon or tab), counted on the header line outside quotes. */
export function csvDelimiter(text) {
  const counts = { ',': 0, ';': 0, '\t': 0 };
  let q = false;
  for (const c of String(text || '')) {
    if (c === '"') q = !q;
    else if (!q && (c === '\n' || c === '\r')) break;
    else if (!q && c in counts) counts[c] += 1;
  }
  const [sep, n] = Object.entries(counts).sort((x, y) => y[1] - x[1])[0];
  return n ? sep : ',';
}

export function parseCsv(text) {
  const rows = [];
  let row = [];
  let cell = '';
  let q = false;
  const s = String(text || '').replace(/^\uFEFF/, '');
  const sep = csvDelimiter(s);
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) {
      if (c === '"' && s[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') q = false;
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === sep) {
      row.push(cell);
      cell = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && s[i + 1] === '\n') i++;
      row.push(cell);
      cell = '';
      if (row.some((x) => x.trim())) rows.push(row);
      row = [];
    } else cell += c;
  }
  row.push(cell);
  if (row.some((x) => x.trim())) rows.push(row);
  return rows;
}

export function fromCsv(text) {
  const rows = parseCsv(text);
  if (rows.length < 2) return [];
  const head = rows[0].map((h) => h.trim().toLowerCase());
  const col = (...names) => head.findIndex((h) => names.some((n) => h === n || h.includes(n)));
  const iModule = col('module', 'suite', 'feature', 'area', 'folder');
  const iTest = col('test case', 'testcase', 'test name', 'title', 'test', 'name', 'scenario');
  const iStatus = col('status', 'result', 'outcome');
  const iError = col('error message', 'error', 'message', 'reason', 'failure');
  const iFile = col('file', 'spec', 'path');
  const iTrace = col('trace');
  if (iStatus < 0) throw new Error(`CSV has no status/result column. Columns: ${rows[0].join(', ')}`);
  return rows.slice(1).map((r) => {
    const st = String(r[iStatus] || '')
      .trim()
      .toLowerCase();
    const status = /flaky/.test(st)
      ? 'flaky'
      : /^(pass|passed|ok|success)/.test(st)
        ? 'passed'
        : /skip|pending|not run|blocked/.test(st)
          ? 'skipped'
          : /fail|error|broken|timedout|timeout/.test(st)
            ? 'failed'
            : 'unknown';
    const err = iError >= 0 ? r[iError] || '' : '';
    return {
      title: iTest >= 0 ? r[iTest] || '' : '',
      file: iFile >= 0 ? r[iFile] || '' : '',
      line: null,
      module: (iModule >= 0 ? r[iModule] : '') || moduleOf(iFile >= 0 ? r[iFile] : '', 'root'),
      project: '',
      status,
      rawError: err,
      stack: err,
      trace: iTrace >= 0 ? r[iTrace] || null : null
    };
  });
}

export function loadReport(file, root = process.cwd()) {
  const text = fs.readFileSync(path.resolve(root, file), 'utf8');
  if (/\.csv$/i.test(file)) return fromCsv(text);
  if (/\.xml$/i.test(file) || /^\s*<\?xml|^\s*<testsuites?\b/.test(text)) return fromJunit(text);
  return fromPlaywrightJson(JSON.parse(text), root);
}

// ---------- grouping ----------

export function triage(tests, root = '') {
  const rows = tests.map((t) => {
    const error = cleanError(t.rawError);
    const where = whereOf(t.stack, root) || (t.file ? `${t.file}${t.line ? `:${t.line}` : ''}` : null);
    const locator = locatorOf(t.rawError);
    return { ...t, error, where, locator, kind: kindOf(t.rawError, t.status === 'flaky') };
  });
  const counts = { total: rows.length, passed: 0, failed: 0, flaky: 0, skipped: 0, unknown: 0 };
  for (const r of rows) counts[r.status] = (counts[r.status] || 0) + 1;
  const bad = rows.filter((r) => r.status === 'failed' || r.status === 'flaky');
  const map = new Map();
  for (const r of bad) {
    const key = signatureOf(r);
    if (!map.has(key)) map.set(key, { kind: r.kind, error: r.error, locator: r.locator, where: r.where, tests: [] });
    map.get(key).tests.push({
      title: r.title,
      file: r.file,
      line: r.line,
      module: r.module,
      project: r.project,
      trace: r.trace,
      context: r.context || null,
      screenshot: r.screenshot || null,
      status: r.status
    });
  }
  const groups = [...map.values()].map((g) =>
    scoreGroup({ ...g, modules: [...new Set(g.tests.map((t) => t.module))] })
  );
  const band = (g) =>
    TEST_SIDE.has(g.kind)
      ? 0
      : g.kind === 'assertion — possible defect'
        ? 1
        : g.kind === 'unknown'
          ? 2
          : g.kind === 'flaky'
            ? 4
            : 3;
  groups.sort((a, b) => band(a) - band(b) || b.score - a.score || b.tests.length - a.tests.length);
  groups.forEach((g, i) => {
    g.id = i + 1;
  });
  const run = counts.passed + counts.failed + counts.flaky;
  // Explicit passes for /qa history, so a test missing from a run is "absent", never an assumed pass.
  const passedKeys = rows.filter((r) => r.status === 'passed').map((r) => testKey(r));
  return { counts, passRate: run ? Math.round((counts.passed / run) * 1000) / 10 : null, groups, passedKeys };
}

const CRITICAL = /@smoke|@critical|@sanity|\bsmoke\b|\bsanity\b|\bcritical\b/i;

/**
 * Confidence, priority and "why" for a group — only from what the report shows (counts, modules,
 * a shared page object or helper, critical tags). Status stays `suspected` until a re-run confirms it.
 */
export function scoreGroup(g) {
  const n = g.tests.length;
  const modules = g.modules.length;
  const sharedCode = Boolean(
    g.where && !/\.(spec|test)\.[cm]?[jt]sx?:/i.test(g.where) && /\.[cm]?[jt]sx?:\d+$/.test(g.where)
  );
  const shared = sharedCode && (modules > 1 || n > 1);
  const critical = g.tests.some((t) => CRITICAL.test(`${t.title} ${t.file}`));
  let confidence;
  if (g.kind === 'flaky') confidence = 'High';
  else if (g.kind === 'unknown') confidence = 'Low';
  else if ((g.locator || sharedCode) && n >= 2) confidence = 'High';
  else if (g.locator || sharedCode || n >= 2) confidence = 'Medium';
  else confidence = 'Low';
  const score = n + 2 * Math.max(0, modules - 1) + (shared ? 3 : 0) + (critical ? 3 : 0);
  let priority;
  if (g.kind === 'flaky') priority = 'Investigate';
  else if (g.kind === 'environment' || g.kind === 'network / API') priority = 'Check environment';
  else if (g.kind === 'assertion — possible defect') priority = 'Decide (bug?)';
  else if (g.kind === 'unknown') priority = 'Investigate';
  else priority = score >= 6 || critical ? 'P1' : score >= 3 ? 'P2' : 'P3';
  const why = [
    `${n} test${n === 1 ? '' : 's'}`,
    modules > 1 ? `${modules} modules` : null,
    shared ? 'shared code' : null,
    critical ? 'critical tag' : null
  ]
    .filter(Boolean)
    .join(' · ');
  return {
    ...g,
    shared,
    critical,
    confidence,
    score,
    priority,
    why,
    status: g.kind === 'flaky' ? 'intermittent (report)' : 'suspected'
  };
}

const ADVICE = {
  'locator / UI change': 'test-side: update the page-object locator',
  'config / test data': 'test-side: set the precondition in the test and restore it after',
  'auth / session': 'test-side: check the login helper / storageState and the test user rights',
  timing: 'test-side: wait for the real state (web-first), never a fixed sleep',
  'assertion — possible defect': 'check first: real product bug, or did the requirement change? (a person decides)',
  'network / API': 'not a test fix: check the API / service, then re-run',
  environment: 'not a code fix: check the environment, then re-run',
  flaky: 'not a real failure: passed on retry — do not "fix" with retries or waits',
  unknown: 'not enough evidence: open the trace first'
};

export function formatTriage(result, file, top = 8) {
  const { counts, passRate, groups } = result;
  const lines = [
    `# QA triage — ${file}`,
    '',
    `Tests ${counts.total} · passed ${counts.passed} · failed ${counts.failed} · flaky ${counts.flaky} · skipped ${counts.skipped}${passRate === null ? '' : ` · pass rate ${passRate}%`}`,
    ''
  ];
  if (!groups.length) {
    lines.push('No failed or flaky tests in this report.');
    return lines.join('\n');
  }
  lines.push(
    `${groups.length} groups. Causes are **suspected** from the report until \`/qa rerun\` confirms them.`,
    ''
  );
  lines.push(
    '| # | Tests | Modules | Type | Confidence | Priority | Why | Error | Where |',
    '|---|---|---|---|---|---|---|---|---|'
  );
  for (const g of groups.slice(0, top)) {
    const err = (g.locator ? `${g.locator} — ` : '') + g.error;
    lines.push(
      `| ${g.id} | ${g.tests.length} | ${g.modules.slice(0, 3).join(', ')}${g.modules.length > 3 ? ' …' : ''} | ${g.kind} | ${g.confidence} | ${g.priority} | ${g.why} | ${err.replace(/\|/g, '/').slice(0, 120)} | ${g.where || '—'} |`
    );
  }
  if (groups.length > top) {
    lines.push('', `${groups.length - top} more group(s) in docs/reports/qa-triage.md (\`--top ${groups.length}\`).`);
  }
  const first = groups.find((g) => TEST_SIDE.has(g.kind)) || groups.find((g) => g.kind !== 'flaky') || groups[0];
  lines.push(
    '',
    `Highest impact: group ${first.id} — ${first.why}${first.shared ? ' (one fix in shared code)' : ''}. ${ADVICE[first.kind]}. Up to ${first.tests.length} test(s) may recover; only a re-run proves it.`,
    '',
    'What next?'
  );
  const opts = [];
  if (first.kind !== 'flaky') {
    opts.push(`\`/qa rerun group ${first.id} yes\` — confirm it is a real, repeatable failure first`);
  }
  if (first.kind !== 'flaky') {
    opts.push(
      TEST_SIDE.has(first.kind)
        ? `\`/qa fix group ${first.id}\` — recommended fix: ${first.tests.length} test(s), ${first.kind}`
        : `\`/qa fix group ${first.id}\` — look closer: ${first.kind} (nothing is changed unless it is a test-side cause)`
    );
  }
  const second = groups.find((g) => g.id !== first.id && g.kind !== 'flaky');
  if (second) opts.push(`\`/qa fix group ${second.id}\` — ${second.tests.length} test(s), ${second.kind}`);
  if (groups.some((g) => g.kind === 'flaky')) opts.push('`flaky` groups — leave them; re-run to confirm, do not patch');
  opts.push('`stop` — read docs/reports/qa-triage.md yourself');
  opts.slice(0, 4).forEach((o, i) => lines.push(`${i + 1}. ${o}`));
  return lines.join('\n');
}

/** One line per triaged run, for /qa history. The same report file (same size + time) is recorded once. */
/** One test's identity across runs: project + file + full title. */
export function testKey(t) {
  return `${t.project || ''}::${t.file || ''}::${t.title}`;
}

export function historyEntry(result, file, stat) {
  const key = testKey;
  const failed = [];
  const flaky = [];
  for (const g of result.groups) for (const t of g.tests) (t.status === 'flaky' ? flaky : failed).push(key(t));
  return {
    at: new Date().toISOString(),
    report: file,
    reportId: stat ? `${stat.size}-${Math.round(stat.mtimeMs)}` : null,
    counts: result.counts,
    passRate: result.passRate,
    failed,
    flaky,
    passed: result.passedKeys || [],
    groups: result.groups.map((g) => ({
      key: `${g.kind} | ${g.locator || ''} | ${g.where || ''}`,
      kind: g.kind,
      tests: g.tests.length,
      error: String(g.error || '').slice(0, 120)
    }))
  };
}

export function appendHistory(entry, root = process.cwd(), keep = 30) {
  const file = path.join(root, '.cursor', 'last-run', 'qa-history.jsonl');
  let rows = [];
  try {
    rows = fs
      .readFileSync(file, 'utf8')
      .split(/\r?\n/)
      .filter(Boolean)
      .map((l) => JSON.parse(l));
  } catch {
    rows = [];
  }
  if (entry.reportId && rows.some((r) => r.report === entry.report && r.reportId === entry.reportId)) return false;
  rows.push(entry);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(
    file,
    `${rows
      .slice(-keep)
      .map((r) => JSON.stringify(r))
      .join('\n')}\n`
  );
  return true;
}

function writeOut(result, file, text) {
  const root = process.cwd();
  try {
    appendHistory(historyEntry(result, file, fs.statSync(path.resolve(root, file))));
  } catch {
    /* history is optional */
  }
  lastRunDir(root);
  const { passedKeys, ...saved } = result;
  fs.writeFileSync(
    path.join(root, '.cursor', 'last-run', 'qa-triage.json'),
    `${JSON.stringify({ report: file, at: new Date().toISOString(), ...saved }, null, 2)}\n`
  );
  fs.mkdirSync(path.join(root, 'docs', 'reports'), { recursive: true });
  fs.writeFileSync(path.join(root, 'docs', 'reports', 'qa-triage.md'), `${text}\n`);
}

function main() {
  const opts = parseArgs(process.argv);
  if (opts.help) {
    console.log('Usage: node <ai-kit>/scripts/run-qa-triage.mjs [report.json|junit.xml|report.csv] [--top N]');
    return 0;
  }
  const file = opts.file || findReport();
  if (!file) {
    console.log(
      'No report found. Give the file: `/qa triage <path>` — Playwright JSON (`--reporter=json`), JUnit XML, or CSV (Excel: Save As CSV).'
    );
    return 1;
  }
  if (!fs.existsSync(path.resolve(file))) {
    console.log(`Report not found: ${file}`);
    return 1;
  }
  let tests;
  try {
    tests = loadReport(file);
  } catch (e) {
    console.log(`Could not read ${file}: ${e.message}`);
    return 1;
  }
  const result = triage(tests, process.cwd());
  const full = formatTriage(result, file, result.groups.length || 1);
  writeOut(result, file, full);
  console.log(formatTriage(result, file, opts.top));
  console.log('\nSaved: docs/reports/qa-triage.md · .cursor/last-run/qa-triage.json');
  return 0;
}

const entry = process.argv[1] ? path.resolve(process.argv[1]) : '';
if (entry === fileURLToPath(import.meta.url)) process.exit(main());
