#!/usr/bin/env node
/**
 * /qa locators — fragile locators across the whole suite, ranked by how many specs they can break. No model.
 *
 *   node <ai-kit>/scripts/run-qa-locators.mjs           whole repo
 *   node <ai-kit>/scripts/run-qa-locators.mjs <folder>  one folder (e.g. the suite or pages/)
 *
 * Same rules as /pr-code-review (nth / index, XPath, deep CSS chains, generated IDs or classes), but on every
 * Playwright file, not only changed lines. Page objects are ranked by the number of specs that import them,
 * so the fixes that protect most tests come first. Changes nothing. Writes .cursor/last-run/qa-locators.json.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { lastRunDir } from './lib/last-run.mjs';
import { PW_FRAGILE_LOCATOR, usesPlaywright } from './playwright-heuristics.mjs';
import { buildReverseGraph, impactOf, listCode, readAliases } from './run-qa-impact.mjs';

export function reasonOf(line) {
  if (/:nth-(?:child|of-type)\(|\.nth\(\s*\d+\s*\)/.test(line)) return 'index / nth';
  if (/['"`](?:xpath=|\/\/|\(\/\/)/.test(line)) return 'XPath';
  if (/\.(?:css|sc|jss|makeStyles|emotion)-[a-z0-9]{4,}/i.test(line)) return 'generated class';
  if (/(?:#|\[id=['"]?)[A-Za-z_-]*(?:\d{4,}|[a-f0-9]{8,}|:r[0-9a-z]+:)/i.test(line)) return 'generated ID';
  return 'deep CSS chain';
}

export function scanText(text) {
  const out = [];
  String(text)
    .split(/\r?\n/)
    .forEach((line, i) => {
      const t = line.trim();
      if (!t || t.startsWith('//') || t.startsWith('*')) return;
      if (PW_FRAGILE_LOCATOR.test(line)) out.push({ line: i + 1, reason: reasonOf(line), text: t.slice(0, 120) });
    });
  return out;
}

export function locatorHealth(files, read, rev, isPw = (f) => usesPlaywright(f, read)) {
  const rows = [];
  for (const f of files) {
    const text = read(f);
    if (!isPw(f)) continue;
    const hits = scanText(text);
    if (!hits.length) continue;
    const imp = impactOf([f], files, rev)[0];
    rows.push({ file: f, hits, specs: imp.specs.length, modules: imp.modules });
  }
  return rows.sort(
    (a, b) => b.specs * b.hits.length - a.specs * a.hits.length || b.specs - a.specs || b.hits.length - a.hits.length
  );
}

export function formatLocators(rows, scanned) {
  const total = rows.reduce((n, r) => n + r.hits.length, 0);
  const lines = [
    '# QA locator health',
    '',
    `${scanned} Playwright file(s) scanned · ${total} fragile locator(s) in ${rows.length} file(s).`,
    ''
  ];
  if (!rows.length) return [...lines, 'No fragile locators found.'].join('\n');
  const by = {};
  for (const r of rows) for (const h of r.hits) by[h.reason] = (by[h.reason] || 0) + 1;
  lines.push(
    `By type: ${Object.entries(by)
      .sort((a, b) => b[1] - a[1])
      .map(([k, v]) => `${k} ${v}`)
      .join(' · ')}`,
    ''
  );
  lines.push('| File | Fragile | Used by specs | Modules | Example |', '|---|---|---|---|---|');
  for (const r of rows.slice(0, 20)) {
    lines.push(
      `| ${r.file} | ${r.hits.length} | ${r.specs} | ${r.modules.join(', ') || '—'} | :${r.hits[0].line} ${r.hits[0].reason} — \`${r.hits[0].text.replace(/\|/g, '/').replace(/`/g, "'")}\` |`
    );
  }
  if (rows.length > 20) lines.push('', `${rows.length - 20} more file(s) in .cursor/last-run/qa-locators.json.`);
  lines.push(
    '',
    'Fix the top file first: replace each with a role + name, label, or test ID that the page really has (ask the app team for a `data-testid` where none exists). Re-run its specs with `--retries=0`.',
    '',
    'What next?'
  );
  lines.push(`1. \`/qa fix "${rows[0].file}"\` — replace its fragile locators (preview first)`);
  lines.push(`2. \`/qa impact ${rows[0].file}\` — see every spec it can break`);
  lines.push('3. `stop`');
  return lines.join('\n');
}

function main() {
  const root = process.cwd();
  const sub = process.argv.slice(2).find((a) => !a.startsWith('--'));
  const all = listCode(root);
  const scope = sub
    ? all.filter((f) => f.startsWith(sub.replace(/\\/g, '/').replace(/\/$/, '') + '/') || f === sub)
    : all;
  const cache = new Map();
  const read = (f) => {
    if (!cache.has(f)) {
      try {
        cache.set(f, fs.readFileSync(path.join(root, f), 'utf8'));
      } catch {
        cache.set(f, '');
      }
    }
    return cache.get(f);
  };
  const aliases = readAliases(root);
  const rev = buildReverseGraph(all, read, aliases);
  // Same aliases for the Playwright check, so files reached only through `@tests/…` imports count too.
  const isPw = (f) => usesPlaywright(f, read, 2, new Set(), aliases);
  const pwFiles = scope.filter(isPw);
  const rows = locatorHealth(pwFiles, read, rev, isPw);
  lastRunDir(root);
  fs.writeFileSync(
    path.join(root, '.cursor', 'last-run', 'qa-locators.json'),
    `${JSON.stringify({ at: new Date().toISOString(), rows }, null, 2)}\n`
  );
  console.log(formatLocators(rows, pwFiles.length));
  return 0;
}

const entry = process.argv[1] ? path.resolve(process.argv[1]) : '';
if (entry === fileURLToPath(import.meta.url)) process.exit(main());
