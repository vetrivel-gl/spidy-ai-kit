#!/usr/bin/env node
/**
 * Small PDF + Markdown record for commands that are not a code review: /address-review (comments handled, replies,
 * fixes) and /update-rules (rule candidates added / rejected). Same look as the review PDFs; built only when the
 * user answers "yes pdf".
 *
 *   node scripts/activity-report.mjs --out reports/review-reports/pr-24/pr-24-address-review [--pr 24] < record.json
 *   node scripts/activity-report.mjs --in record.json --out reports/review-reports/update-rules/update-rules
 *
 * record.json:
 *   { "kind": "address-review" | "update-rules", "title": "…", "prUrl": "…", "summary": "…",
 *     "counts": { "Valid": 2, "Not valid": 1 }, "rows": [ { … } ], "columns": [ { "key": "reply", "label": "Reply" } ],
 *     "sections": [ { "heading": "New rule candidates", "items": ["…"] } ] }
 * Without "columns", the default columns for the kind are used. Paths map to the central reports folder (run folder,
 * never replaced) like every other report. Writes <out>.md and <out>.pdf (keeps <out>.html when no PDF engine is found).
 */

import fs from 'node:fs';
import path from 'node:path';
import { redactSnippet } from './code-review-redact.mjs';
import { resolveReportPath, nextFreeBase, findGitRoot, tagFrom } from './report-paths.mjs';
import { tryWritePdf } from './pdf-print.mjs';

const DEFAULT_COLUMNS = {
  'address-review': [
    { key: 'n', label: '#' },
    { key: 'comment', label: 'Comment' },
    { key: 'author', label: 'From' },
    { key: 'location', label: 'Location' },
    { key: 'verdict', label: 'Verdict' },
    { key: 'gate', label: 'Severity / gate' },
    { key: 'why', label: 'Why' },
    { key: 'reply', label: 'Reply' },
    { key: 'fix', label: 'Fix made' }
  ],
  'update-rules': [
    { key: 'id', label: 'Candidate' },
    { key: 'candidate', label: 'Lesson' },
    { key: 'seen', label: 'Seen' },
    { key: 'from', label: 'From' },
    { key: 'scope', label: 'Scope' },
    { key: 'form', label: 'Form' },
    { key: 'where', label: 'Where' },
    { key: 'decision', label: 'Decision' },
    { key: 'rule', label: 'New rule' }
  ]
};
const TITLES = {
  'address-review': 'Review comments addressed',
  'update-rules': 'Kit rules updated from review comments'
};

const ARGS = {};
for (let i = 2; i < process.argv.length; i++) {
  const a = process.argv[i];
  if (!a.startsWith('--')) continue;
  const n = process.argv[i + 1];
  ARGS[a.slice(2)] = n !== undefined && !n.startsWith('--') ? (i++, n) : true;
}
const str = (v) => (v && v !== true ? String(v) : '');
const fail = (m) => {
  console.error(`activity-report: ${m}`);
  process.exit(1);
};

const esc = (s) =>
  String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
const clean = (v) => redactSnippet(Array.isArray(v) ? v.join(', ') : v === null || v === undefined ? '' : String(v));
const mdCell = (v) => clean(v).replace(/\|/g, '\\|').replace(/\r?\n/g, '<br>');
const tone = (v) => {
  const t = String(v || '').toLowerCase();
  if (/not valid|reject|fail|critical/.test(t)) return 'bad';
  if (/partial|pending|high|recommended/.test(t)) return 'warn';
  if (/^valid|added|fixed|pass|ok/.test(t)) return 'ok';
  return '';
};

async function main() {
  let text = '';
  try {
    text = ARGS.in ? fs.readFileSync(str(ARGS.in), 'utf8') : fs.readFileSync(0, 'utf8');
  } catch (e) {
    fail(`no record JSON (${e.message})`);
  }
  let rec;
  try {
    rec = JSON.parse(text);
  } catch (e) {
    fail(`record is not valid JSON: ${e.message}`);
  }
  const kind = String(rec.kind || 'address-review');
  const columns =
    Array.isArray(rec.columns) && rec.columns.length
      ? rec.columns
      : DEFAULT_COLUMNS[kind] || DEFAULT_COLUMNS['address-review'];
  const rows = Array.isArray(rec.rows) ? rec.rows : [];
  const title = rec.title || TITLES[kind] || 'Review record';
  const outArg = str(ARGS.out) || `reports/review-reports/${kind}/${kind}`;
  const outBase = nextFreeBase(
    resolveReportPath(outArg.replace(/\.(?:pdf|md)$/i, ''), {
      repo: findGitRoot(),
      tag: tagFrom({ pr: ARGS.pr || rec.pr, file: outArg })
    }),
    ['.pdf', '.html', '.md']
  );
  fs.mkdirSync(path.dirname(outBase), { recursive: true });
  const date = new Date().toISOString().slice(0, 10);

  // Markdown
  const md = [`# ${title}`, '', `${date}${rec.prUrl ? ` · ${rec.prUrl}` : ''}`, ''];
  if (rec.summary) md.push(clean(rec.summary), '');
  const counts = Object.entries(rec.counts || {});
  if (counts.length) md.push(counts.map(([k, v]) => `**${k}:** ${v}`).join(' · '), '');
  if (rows.length) {
    md.push(`| ${columns.map((c) => c.label).join(' | ')} |`, `|${columns.map(() => ':---').join('|')}|`);
    for (const r of rows) md.push(`| ${columns.map((c) => mdCell(r[c.key])).join(' | ')} |`);
    md.push('');
  }
  for (const s of rec.sections || []) {
    md.push(`## ${s.heading}`, '');
    for (const it of s.items || []) md.push(`- ${clean(it)}`);
    md.push('');
  }
  fs.writeFileSync(`${outBase}.md`, md.join('\n'), 'utf8');

  // HTML → PDF
  const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(title)}</title><style>
  @page { size: A4 landscape; margin: 12mm 10mm; }
  body { font: 10.5pt/1.45 "Segoe UI", Arial, sans-serif; color: #111827; margin: 0; }
  h1 { font-size: 17pt; margin: 0 0 2px; } h2 { font-size: 12.5pt; margin: 16px 0 6px; }
  .meta { color: #4b5563; margin-bottom: 10px; }
  .summary { background: #f3f6ff; border-left: 4px solid #2f5bea; padding: 8px 12px; border-radius: 6px; margin: 8px 0 12px; }
  .counts { display: flex; gap: 8px; flex-wrap: wrap; margin: 6px 0 12px; }
  .count { border: 1px solid #e5e7eb; border-radius: 8px; padding: 6px 12px; } .count b { font-size: 14pt; display: block; }
  table { width: 100%; border-collapse: collapse; font-size: 9.5pt; } th, td { text-align: left; vertical-align: top; padding: 5px 7px; border-bottom: 1px solid #e5e7eb; }
  th { background: #f2f4f8; } tr { break-inside: avoid; }
  .ok { color: #027a48; font-weight: 600; } .warn { color: #b54708; font-weight: 600; } .bad { color: #b42318; font-weight: 600; }
  td.reply { background: #fbfcfe; font-style: italic; }
  ul { margin: 4px 0 0 18px; padding: 0; } footer { color: #6b7280; font-size: 8.5pt; margin-top: 14px; }
</style></head><body>
<h1>${esc(title)}</h1><div class="meta">${esc(date)}${rec.prUrl ? ` · ${esc(rec.prUrl)}` : ''}</div>
${rec.summary ? `<div class="summary">${esc(clean(rec.summary))}</div>` : ''}
${counts.length ? `<div class="counts">${counts.map(([k, v]) => `<div class="count"><b>${esc(v)}</b>${esc(k)}</div>`).join('')}</div>` : ''}
${
  rows.length
    ? `<table><thead><tr>${columns.map((c) => `<th>${esc(c.label)}</th>`).join('')}</tr></thead><tbody>${rows
        .map(
          (r) =>
            `<tr>${columns
              .map((c) => {
                const v = clean(r[c.key]);
                const cls =
                  c.key === 'reply' ? 'reply' : ['verdict', 'decision', 'gate'].includes(c.key) ? tone(v) : '';
                return `<td${cls ? ` class="${cls}"` : ''}>${esc(v).replace(/\r?\n/g, '<br>')}</td>`;
              })
              .join('')}</tr>`
        )
        .join('')}</tbody></table>`
    : '<p>No rows.</p>'
}
${(rec.sections || []).map((s) => `<h2>${esc(s.heading)}</h2><ul>${(s.items || []).map((it) => `<li>${esc(clean(it))}</li>`).join('')}</ul>`).join('')}
<footer>Generated by the review kit (${esc(kind)}) · secrets redacted</footer></body></html>`;
  const htmlPath = `${outBase}.html`;
  fs.writeFileSync(htmlPath, html, 'utf8');
  const pdfOk = await tryWritePdf(htmlPath, `${outBase}.pdf`);
  if (pdfOk) {
    fs.rmSync(htmlPath, { force: true });
    console.log(`PDF:  ${outBase.replace(/\\/g, '/')}.pdf`);
  } else {
    console.log(`HTML: ${htmlPath.replace(/\\/g, '/')} (no PDF engine — open it and print to PDF)`);
  }
  console.log(`MD:   ${outBase.replace(/\\/g, '/')}.md`);
}

main().catch((e) => fail(e?.message || String(e)));
