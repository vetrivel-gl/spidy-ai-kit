#!/usr/bin/env node
/**
 * Run the real analysis tools a repo already has (or the runner provides) and write one normalised JSON that
 * code-review-scan.mjs can merge with `--tools <file>`. Deterministic signals beat regex: known CVEs without web search,
 * real lint / type errors, secret detection on the diff.
 *
 *   node scripts/tool-checks.mjs --repo <git-root> --base <sha|branch> --out reports/review-reports/pr-4/tools.json
 *   node scripts/tool-checks.mjs --repo . --base origin/main --only npm-audit,gitleaks
 *
 * Tools (each runs only when it applies and is available; otherwise it is listed with the reason):
 *   npm-audit      package-lock.json present                        → advisories (High / Critical as Mandatory)
 *   composer-audit composer.lock present and composer on PATH
 *   pip-audit      requirements*.txt / pyproject present and pip-audit on PATH
 *   gitleaks       gitleaks on PATH                                  → secrets in the commits of this diff
 *   semgrep        semgrep on PATH                                   → `semgrep scan --config auto` on changed files
 *   eslint         node_modules/.bin/eslint present                  → changed JS / TS files
 *   tsc            node_modules/.bin/tsc and tsconfig.json present   → type errors in changed files
 *
 * Output: { generatedAt, base, tools: [{ tool, ran, reason?, findings: [{ rule, severity, file, line, message }] }] }
 * Read-only: no --fix, no installs, no writes outside --out.
 */

import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const ARGS = {};
for (let i = 2; i < process.argv.length; i++) {
  const a = process.argv[i];
  if (a.startsWith('--')) {
    const n = process.argv[i + 1];
    ARGS[a.slice(2)] = n && !n.startsWith('--') ? (i++, n) : true;
  }
}
const repo = path.resolve(String(ARGS.repo || '.'));
const base = ARGS.base && ARGS.base !== true ? String(ARGS.base) : 'origin/main';
const only = ARGS.only && ARGS.only !== true ? new Set(String(ARGS.only).split(',')) : null;
const timeoutMs = Number(ARGS.timeout) * 1000 || 240_000;
const isWin = process.platform === 'win32';

const run = (cmd, args, opts = {}) => {
  const r = spawnSync(cmd, args, {
    cwd: repo,
    encoding: 'utf8',
    maxBuffer: 100 * 1024 * 1024,
    timeout: timeoutMs,
    shell: isWin && !path.isAbsolute(cmd),
    ...opts
  });
  return { ok: r.status === 0, status: r.status, stdout: r.stdout || '', stderr: r.stderr || '', error: r.error };
};
const onPath = (cmd) => {
  const r = spawnSync(isWin ? 'where' : 'which', [cmd], { encoding: 'utf8' });
  return r.status === 0;
};
const exists = (rel) => fs.existsSync(path.join(repo, rel));
const parse = (text) => {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
};

const changed = (() => {
  const r = run('git', ['diff', '--name-only', '--diff-filter=ACMR', `${base}...HEAD`]);
  const list = r.ok
    ? r.stdout.split('\n')
    : run('git', ['diff', '--name-only', '--diff-filter=ACMR', base]).stdout.split('\n');
  return list.map((s) => s.trim()).filter(Boolean);
})();
const changedJs = changed.filter((f) => /\.(?:[cm]?[jt]sx?|vue)$/i.test(f) && exists(f));

const sevFromAudit = (s) =>
  ({ critical: 'Critical', high: 'High', moderate: 'Medium', medium: 'Medium', low: 'Low', info: 'Low' })[
    String(s).toLowerCase()
  ] || 'Medium';

const TOOLS = {
  'npm-audit'() {
    if (!exists('package-lock.json')) return { ran: false, reason: 'no package-lock.json' };
    const r = run('npm', ['audit', '--json', '--package-lock-only']);
    const doc = parse(r.stdout);
    if (!doc) return { ran: false, reason: `npm audit failed: ${(r.stderr || '').slice(0, 160)}` };
    const findings = [];
    for (const [name, v] of Object.entries(doc.vulnerabilities || {})) {
      const via = (v.via || []).filter((x) => typeof x === 'object');
      const title = via.map((x) => x.title).filter(Boolean)[0] || 'vulnerable dependency';
      const url = via.map((x) => x.url).filter(Boolean)[0] || '';
      findings.push({
        rule: 'dependency-advisory',
        severity: sevFromAudit(v.severity),
        file: '',
        message: `${name}@${v.range || ''} — ${title}${url ? ` (${url})` : ''}${v.fixAvailable ? ' — fix available' : ''}`
      });
    }
    return { ran: true, findings };
  },
  'composer-audit'() {
    if (!exists('composer.lock')) return { ran: false, reason: 'no composer.lock' };
    if (!onPath('composer')) return { ran: false, reason: 'composer not on PATH' };
    const doc = parse(run('composer', ['audit', '--format=json', '--locked']).stdout);
    if (!doc) return { ran: false, reason: 'composer audit gave no JSON' };
    const findings = [];
    for (const [pkg, list] of Object.entries(doc.advisories || {})) {
      for (const a of list) {
        findings.push({
          rule: 'dependency-advisory',
          severity: sevFromAudit(a.severity || 'high'),
          file: '',
          message: `${pkg} — ${a.title} (${a.link || a.cve || ''})`
        });
      }
    }
    return { ran: true, findings };
  },
  'pip-audit'() {
    const req = ['requirements.txt', 'requirements-dev.txt'].find(exists);
    if (!req && !exists('pyproject.toml')) return { ran: false, reason: 'no requirements / pyproject' };
    if (!onPath('pip-audit')) return { ran: false, reason: 'pip-audit not on PATH (pip install pip-audit)' };
    const args = req ? ['-r', req, '-f', 'json'] : ['-f', 'json'];
    const doc = parse(run('pip-audit', args).stdout);
    if (!doc) return { ran: false, reason: 'pip-audit gave no JSON' };
    const findings = [];
    for (const d of doc.dependencies || doc || []) {
      for (const v of d.vulns || []) {
        findings.push({
          rule: 'dependency-advisory',
          severity: 'High',
          file: '',
          message: `${d.name}@${d.version} — ${v.id}${v.fix_versions?.length ? ` (fix: ${v.fix_versions.join(', ')})` : ''}`
        });
      }
    }
    return { ran: true, findings };
  },
  gitleaks() {
    if (!onPath('gitleaks')) return { ran: false, reason: 'gitleaks not on PATH' };
    const report = path.join(repo, '.git', 'gitleaks-report.json');
    // gitleaks 8.19+: `gitleaks git`; older: `gitleaks detect`.
    let r = run('gitleaks', [
      'git',
      '--log-opts',
      `${base}..HEAD`,
      '--report-format',
      'json',
      '--report-path',
      report,
      '--no-banner',
      '--redact'
    ]);
    if (r.error || /unknown command/i.test(r.stderr)) {
      r = run('gitleaks', [
        'detect',
        '--log-opts',
        `${base}..HEAD`,
        '--report-format',
        'json',
        '--report-path',
        report,
        '--no-banner',
        '--redact'
      ]);
    }
    const doc = parse(fs.existsSync(report) ? fs.readFileSync(report, 'utf8') : '[]') || [];
    try {
      fs.rmSync(report, { force: true });
    } catch {
      /* ignore */
    }
    return {
      ran: true,
      findings: doc.map((l) => ({
        rule: `secret/${l.RuleID || 'leak'}`,
        severity: 'Critical',
        file: l.File,
        line: l.StartLine,
        message: `${l.Description || 'Secret'} (redacted) in commit ${String(l.Commit || '').slice(0, 8)}`
      }))
    };
  },
  semgrep() {
    if (!onPath('semgrep')) return { ran: false, reason: 'semgrep not on PATH (pip install semgrep)' };
    const files = changed.filter(exists);
    if (!files.length) return { ran: true, findings: [] };
    const doc = parse(
      run('semgrep', [
        'scan',
        '--config',
        String(ARGS['semgrep-config'] || 'auto'),
        '--json',
        '--quiet',
        '--metrics=off',
        ...files.slice(0, 400)
      ]).stdout
    );
    if (!doc) return { ran: false, reason: 'semgrep gave no JSON' };
    const sev = (s) => ({ ERROR: 'High', WARNING: 'Medium', INFO: 'Low' })[s] || 'Medium';
    return {
      ran: true,
      findings: (doc.results || []).map((x) => ({
        rule: x.check_id,
        severity: sev(x.extra?.severity),
        file: x.path,
        line: x.start?.line,
        message: String(x.extra?.message || '').slice(0, 300)
      }))
    };
  },
  eslint() {
    const bin = path.join(repo, 'node_modules', '.bin', isWin ? 'eslint.cmd' : 'eslint');
    if (!fs.existsSync(bin)) return { ran: false, reason: 'no local eslint (node_modules/.bin/eslint)' };
    if (!changedJs.length) return { ran: true, findings: [] };
    const doc = parse(
      run(bin, ['--format', 'json', '--no-error-on-unmatched-pattern', ...changedJs], { shell: isWin }).stdout
    );
    if (!doc) return { ran: false, reason: 'eslint gave no JSON' };
    const findings = [];
    for (const f of doc) {
      for (const msg of f.messages || []) {
        findings.push({
          rule: msg.ruleId || 'parse-error',
          severity: msg.severity === 2 ? 'Medium' : 'Low',
          file: path.relative(repo, f.filePath).replace(/\\/g, '/'),
          line: msg.line,
          message: msg.message
        });
      }
    }
    return { ran: true, findings };
  },
  tsc() {
    const bin = path.join(repo, 'node_modules', '.bin', isWin ? 'tsc.cmd' : 'tsc');
    if (!fs.existsSync(bin) || !exists('tsconfig.json')) return { ran: false, reason: 'no local tsc or tsconfig.json' };
    const r = run(bin, ['--noEmit', '--pretty', 'false'], { shell: isWin });
    const changedSet = new Set(changed);
    const findings = [];
    for (const line of (r.stdout + r.stderr).split('\n')) {
      const m = /^(.+?)\((\d+),\d+\): error (TS\d+): (.+)$/.exec(line.trim());
      if (!m) continue;
      const file = m[1].replace(/\\/g, '/');
      if (!changedSet.has(file)) continue; // only errors in files this diff touches
      findings.push({ rule: m[3], severity: 'High', file, line: Number(m[2]), message: m[4] });
    }
    return { ran: true, findings };
  }
};

const out = { generatedAt: new Date().toISOString(), repo, base, changedFiles: changed.length, tools: [] };
for (const [name, fn] of Object.entries(TOOLS)) {
  if (only && !only.has(name)) continue;
  const started = Date.now();
  let res;
  try {
    res = fn();
  } catch (e) {
    res = { ran: false, reason: `error: ${e.message}` };
  }
  out.tools.push({
    tool: name,
    ran: res.ran,
    reason: res.reason || null,
    ms: Date.now() - started,
    findings: res.findings || []
  });
  console.error(`${name}: ${res.ran ? `${(res.findings || []).length} finding(s)` : `skipped — ${res.reason}`}`);
}

const json = JSON.stringify(out, null, 2);
if (ARGS.out && ARGS.out !== true) {
  fs.mkdirSync(path.dirname(path.resolve(String(ARGS.out))), { recursive: true });
  fs.writeFileSync(String(ARGS.out), json, 'utf8');
  console.error(`Tool results: ${ARGS.out}`);
} else {
  process.stdout.write(json + '\n');
}
