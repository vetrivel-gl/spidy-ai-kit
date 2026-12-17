#!/usr/bin/env node
/**
 * Build references/lens-index.md: a one-page index of every lens — its Mandatory checks as one line each.
 * The reviewer reads the index first and opens a full lens only for the rows that apply to the diff (fewer tokens).
 *
 *   node scripts/build-lens-index.mjs            # writes cursor/skills/code-review/references/lens-index.md
 *   node scripts/build-lens-index.mjs --check    # exit 1 when the index is out of date (used by the tests)
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const refDir = path.join(here, '..', 'cursor', 'skills', 'code-review', 'references');
const outFile = path.join(refDir, 'lens-index.md');

const LENSES = [
  ['general.md', 'Every PR'],
  ['api-testing.md', 'API testing'],
  ['ui-testing.md', 'UI automation / e2e'],
  ['playwright-typescript.md', 'Playwright + TypeScript'],
  ['frontend.md', 'Frontend app'],
  ['backend.md', 'Backend service'],
  ['ci-cd.md', 'CI / CD (surface ci)'],
  ['infrastructure.md', 'Docker / IaC (surfaces docker, iac)'],
  ['database.md', 'Database (surface migrations)'],
  ['unit-testing.md', 'Unit tests (surface unit-tests)'],
  ['selenium-java.md', 'Selenium / TestNG / BDD'],
  ['performance-testing.md', 'Performance tests'],
  ['contract-testing.md', 'Contract tests'],
  ['mobile-testing.md', 'Mobile tests'],
  ['accessibility-testing.md', 'Accessibility']
];

const clean = (s) => s.replace(/\s+/g, ' ').replace(/\|/g, '/').trim();

function mandatoryRows(text) {
  const rows = [];
  for (const raw of text.split(/\r?\n/)) {
    // Prose rules: "- **Title …** … (High / Mandatory)" or "… → **P1 Mandatory**".
    if (!/^\|/.test(raw)) {
      // "**Title (High / Mandatory):** …", "- **Title** … (High / Mandatory)", "### 5.1 Title (High / Mandatory)".
      const GATE = /\((?:Critical|High)[^)]*Mandatory[^)]*\)/;
      const inBold = /^\s*(?:[-*]|\d+\.)?\s*\*\*([^*]+?)\s*\((?:Critical|High)[^)]*Mandatory[^)]*\):?\*\*/.exec(raw);
      const afterBold = /^\s*(?:[-*]|\d+\.)\s+\*\*([^*]+)\*\*/.exec(raw);
      const heading = /^#{2,4}\s+(?:[\d.]+\s+)?(.+?)\s*\((?:Critical|High)[^)]*Mandatory[^)]*\)/.exec(raw);
      const title = inBold?.[1] || heading?.[1] || (afterBold && GATE.test(raw) ? afterBold[1] : null);
      if (title) rows.push(clean(title).replace(/[:.]$/, '').slice(0, 110));
      continue;
    }
    const line = raw.replace(/\\\|/g, '/');
    if (!/^\|/.test(line) || /^\|\s*:?-{2,}/.test(line)) continue;
    const cells = line
      .split('|')
      .slice(1, -1)
      .map((c) => c.trim());
    if (cells.length < 2) continue;
    const gateIdx = cells.findIndex((c) => /^(?:Mandatory|Recommended|Optional)\b/i.test(c) || /Mandatory/.test(c));
    const isMandatory = cells.some((c) => /\bMandatory\b/.test(c)) && !/^Gate$/i.test(cells[1] || '');
    if (!isMandatory) continue;
    const id = /^[A-Z][A-Z0-9-]*\d[a-z]?$/.test(cells[0]) ? cells[0] : '';
    const LABEL =
      /^(?:\*\*)?(?:Critical|High|Medium|Low|Mandatory|Recommended|Optional|When applicable|Separate|P[0-3])\b/i;
    const check = id
      ? cells[gateIdx === 1 ? 2 : 1]
      : cells.find((c) => c && !LABEL.test(c) && !/^`[^`]+`$/.test(c)) || '';
    if (!check || /^(?:Check|Id|Area|Priority)$/i.test(check)) continue;
    rows.push(`${id ? `\`${id}\` ` : ''}${clean(check).replace(/\*\*/g, '').slice(0, 110)}`);
  }
  return rows;
}

const parts = [
  '# Lens index (generated — do not edit)',
  '',
  'Read this first. Each line is a **Mandatory** check of a lens. Open the full lens file only for the rows that apply to the',
  'files in this diff (`meta.applyLenses`, `meta.surfaces`), then walk its Recommended / Optional rows for those files.',
  'Regenerate with `node scripts/build-lens-index.mjs` after editing a lens.',
  ''
];
for (const [file, title] of LENSES) {
  const p = path.join(refDir, file);
  if (!fs.existsSync(p)) continue;
  const rows = mandatoryRows(fs.readFileSync(p, 'utf8'));
  parts.push(`## ${title} — [${file}](${file})`, '');
  if (!rows.length) parts.push('- _No table rows marked Mandatory; read the lens._');
  for (const r of rows.slice(0, 40)) parts.push(`- ${r}`);
  if (rows.length > 40) parts.push(`- _…${rows.length - 40} more in the lens._`);
  parts.push('');
}
const md = parts.join('\r\n');

if (process.argv.includes('--check')) {
  const cur = fs.existsSync(outFile) ? fs.readFileSync(outFile, 'utf8') : '';
  if (cur !== md) {
    console.error('lens-index.md is out of date — run node scripts/build-lens-index.mjs');
    process.exit(1);
  }
  console.log('lens-index.md is up to date');
} else {
  fs.writeFileSync(outFile, md, 'utf8');
  console.log(`Wrote ${path.relative(process.cwd(), outFile)}`);
}
