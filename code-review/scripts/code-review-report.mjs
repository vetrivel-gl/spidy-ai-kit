#!/usr/bin/env node
/**
 * Build a shareable HTML + PDF code-review report (charts + left-aligned tables).
 *
 *   node scripts/code-review-report.mjs --scan scan.json --out reports/review-reports/pr-4/pr-4-review
 *   node scripts/code-review-report.mjs --scan scan.json --findings findings.json --out reports/review-reports/pr-4/pr-4-review --title "PR #4"
 *
 * findings.json shape (optional, from LLM review — PDF is 100% script-driven from this file):
 * {
 *   "title": "PR #4 review",
 *   "prUrl": "https://...",
 *   "mergeRecommendation": "DO NOT MERGE | MERGE WITH WAIVERS | OK TO MERGE",
 *   "verdict": "CHANGES REQUESTED | COMMENT ONLY | APPROVE",
 *   "findings": [{ "waiver": "reason + owner", "currentCode": "...", "suggestedChange": "..." }],
 *   "score": { "total": 90, "max": 100, "target": 85 },
 *   "summary": "...",
 *   "residualRisk": "...",
 *   "scanNotes": "...",
 *   "findings": [
 *     {
 *       "severity":"High", "fixGate":"mandatory", "location":"a.ts:1", "rule":"...",
 *       "problem":"...", "recommendation":"...", "confidence":"high",
 *       "whyItMatters":"...",
 *       "currentCode":"...", "suggestedChange":"...",
 *       "reviewComment":"optional full GitHub-ready markdown block",
 *       "category":"optional: helpers | cleanup | hardcoded-data | standards | shared-config"
 *     }
 *   ],
 *   "reviewType": "optional: functional (functional verification report)",
 *   "areaStatus": [ { "area": "cleanup", "status": "fail", "note": "..." } ]
 * }
 *
 * Re-review / final extra fields (optional — omitted JSON keeps the first-pass /pr-code-review layout):
 * {
 *   "kind": "re-review" | "final",
 *   "headCommit": "abc1234",
 *   "previousFindings": [{ "location":"a.ts:1", "title":"…", "severity":"High", "fixGate":"mandatory", "status":"FULLY_FIXED", "evidence":"…" }],
 *   "checklist": [{ "id":"SEC-1", "gate":"mandatory", "group":"Security", "item":"…", "result":"PASS", "evidence":"…" }]
 * }
 *
 * Writes <out>.pdf and <out>-pr-summary.md. HTML is only the PDF source and is
 * deleted after the PDF is written. Findings JSON is left in place (the caller writes it).
 * PDF uses Playwright if available (playwright / @playwright/test); otherwise the HTML is kept.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { redactSnippet } from './code-review-redact.mjs';
import { normalizeFinding, validateFinding, rangesFromScan } from './findings-schema.mjs';
import {
  resolveReportPath,
  resolveReportInput,
  historyTarget,
  nextFreeBase,
  isCentral,
  findGitRoot,
  tagFrom
} from './report-paths.mjs';
import { CATEGORY_LABELS } from './functional-review-rules.mjs';
import { prepareReviewFolder } from './review-folder.mjs';
import { tryWritePdf } from './pdf-print.mjs';
import { scoreAndMerge, scoreBand, scoreBadgeClass, mergeAdvice, normalizeSeverity } from './code-review-score.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ARGS = parseArgs(process.argv.slice(2));

async function main() {
  // Paths under reports/review-reports/ map to the central reports folder when install.mjs --global set one.
  // Any path (reports/review-reports/…, pr24-review in the repo root …) maps to the central folder when one is set.
  const gitRoot = findGitRoot();
  const outArg = String(ARGS.out || ARGS.output || `code-review-report-${Date.now()}`).replace(/\.pdf$/i, '');
  const readHints = (f) => {
    const t = tagFrom({ pr: ARGS.pr, file: f });
    return { repo: gitRoot, tag: t !== 'local' ? t : tagFrom({ file: outArg }) };
  };
  const scanPath = ARGS.scan && ARGS.scan !== true ? resolveReportInput(String(ARGS.scan), readHints(ARGS.scan)) : null;
  const findingsPath =
    ARGS.findings && ARGS.findings !== true
      ? resolveReportInput(String(ARGS.findings), readHints(ARGS.findings))
      : null;

  if (!scanPath && !findingsPath) {
    fail('Pass --scan <scan.json> and/or --findings <findings.json> and --out <path-without-ext>');
  }

  const scan = scanPath ? JSON.parse(readJsonFile(scanPath)) : null;
  const findingsDoc = findingsPath ? JSON.parse(readJsonFile(findingsPath)) : null;
  // Central folder: the current run of <repo>/<pr-n>/; a report made again in the same run gets _2, _3 … (never replaced).
  const outBase = nextFreeBase(
    resolveReportPath(outArg, {
      repo: scan?.meta?.repo || findingsDoc?.meta?.repo || gitRoot,
      tag: tagFrom({ pr: ARGS.pr || scan?.meta?.pr || findingsDoc?.meta?.pr, file: outArg })
    })
  );

  const model = buildModel(scan, findingsDoc, ARGS, outBase);
  const html = renderHtml(model);

  // reports/review-reports/review-reports/<tag>/: create it, and drop earlier reviews of other targets.
  const cleared = prepareReviewFolder(outBase);
  if (cleared.length) console.log(`Cleared previous reviews from review-reports/: ${cleared.join(', ')}`);
  const htmlPath = `${outBase}.html`;
  const pdfPath = `${outBase}.pdf`;
  const prSummaryPath = `${outBase}-pr-summary.md`;
  // HTML exists only so Playwright can print the PDF. It is removed once the PDF is written.
  fs.writeFileSync(htmlPath, html, 'utf8');

  const pdfOk = await tryWritePdf(htmlPath, pdfPath);
  if (pdfOk) console.log(`PDF:  ${pdfPath}`);
  else {
    console.log(`PDF:  skipped (Playwright not found). HTML left at ${htmlPath}`);
  }

  fs.writeFileSync(prSummaryPath, model.prSummaryMarkdown, 'utf8');
  console.log(`PR summary: ${prSummaryPath}`);
  if (findingsPath) console.log(`Findings: ${path.resolve(findingsPath)}`);
  appendHistory(model, scan, outBase);

  if (!ARGS['keep-intermediate']) {
    // Kept: <out>.pdf, <out>-pr-summary.md, and the findings JSON the caller wrote.
    // Removed: the HTML source (when the PDF exists) plus scan/diff inputs in this folder.
    // Central run folders keep the scan, so the report can be made again from the same run (_2, _3 …).
    const keepScan = isCentral(outBase);
    const removable = [...(pdfOk ? [htmlPath] : []), ...(keepScan ? [] : [scanPath, scan?.meta?.diffFile])];
    const removed = removeIntermediates(removable, path.dirname(outBase));
    if (removed.length) {
      console.log(`Removed intermediates: ${removed.map((p) => path.basename(p)).join(', ')}`);
    }
  }
}

/** Delete generated inputs that sit in the report folder; never touches anything outside it. */
function removeIntermediates(paths, reportDir) {
  const dir = path.resolve(reportDir).toLowerCase() + path.sep;
  const removed = [];
  for (const p of paths) {
    if (!p) continue;
    const abs = path.resolve(String(p));
    if (!abs.toLowerCase().startsWith(dir) || !fs.existsSync(abs)) continue;
    try {
      fs.unlinkSync(abs);
      removed.push(abs);
    } catch {
      /* locked or already gone — leave it */
    }
  }
  return removed;
}

function decorateScore(score) {
  if (!score || typeof score !== 'object') return score;
  const total = Number(score.total);
  const n = Number.isFinite(total) ? total : 0;
  return {
    ...score,
    band: score.band || scoreBand(n),
    badgeClass: score.badgeClass || scoreBadgeClass(n)
  };
}

/**
 * Review checklist (auto PASS / FAIL / NO FINDINGS from remaining findings when the findings JSON has no checklist).
 * Single source: references/review-checklist.json — rows with "report": true. Looked up next to the kit, then in the
 * installed skill folders (.claude / .cursor / .github), then the user folder (global install). CODE_REVIEW_CHECKLIST
 * overrides the path.
 */
const DEFAULT_REVIEW_CHECKLIST = loadReviewChecklist();

function loadReviewChecklist() {
  const rel = ['references', 'review-checklist.json'];
  const home = process.env.USERPROFILE || process.env.HOME || '';
  const candidates = [
    process.env.CODE_REVIEW_CHECKLIST,
    path.join(__dirname, '..', 'cursor', 'skills', 'code-review', ...rel),
    path.join(process.cwd(), '.claude', 'skills', 'code-review', ...rel),
    path.join(process.cwd(), '.cursor', 'skills', 'code-review', ...rel),
    path.join(process.cwd(), '.github', 'code-review', ...rel),
    path.join(__dirname, '..', '.claude', 'skills', 'code-review', ...rel),
    path.join(__dirname, '..', '.cursor', 'skills', 'code-review', ...rel),
    path.join(__dirname, '..', '.github', 'code-review', ...rel),
    path.join(__dirname, '..', 'skills', 'code-review', ...rel),
    home && path.join(home, '.claude', 'skills', 'code-review', ...rel),
    home && path.join(home, '.cursor', 'skills', 'code-review', ...rel)
  ].filter(Boolean);
  for (const file of candidates) {
    try {
      const doc = JSON.parse(fs.readFileSync(file, 'utf8'));
      const items = (doc.items || []).filter((i) => i && i.id && i.report !== false);
      if (items.length) return items.map((i) => ({ ...i, rules: i.rules || i.scanRules || [] }));
    } catch {
      /* try the next location */
    }
  }
  console.error('code-review-report: review-checklist.json not found — the checklist section will be empty.');
  return [];
}

/** Review checklist rows ({ id, group, item, result }); functional area rows are kept apart. */
function reviewChecklistRows(findingsDoc) {
  const rows = Array.isArray(findingsDoc?.checklist) ? findingsDoc.checklist : [];
  return rows.filter((r) => r && !r.area);
}

/** Functional per-area status rows ({ area, status, note }) from `areaStatus` or legacy `checklist`. */
function functionalAreaStatus(findingsDoc) {
  const rows = [
    ...(Array.isArray(findingsDoc?.areaStatus) ? findingsDoc.areaStatus : []),
    ...(Array.isArray(findingsDoc?.checklist) ? findingsDoc.checklist : [])
  ];
  return rows.filter((r) => r && r.area);
}

function findingMatchesChecklistRules(f, rules) {
  if (!rules?.length) return false;
  const rule = String(f.rule || '').toLowerCase();
  const prob = String(f.problem || '').toLowerCase();
  const title = String(f.title || '').toLowerCase();
  return rules.some((r) => rule.includes(r) || prob.includes(r) || title.includes(r));
}

function resolveReviewChecklist(m, findingsDoc) {
  const rows = reviewChecklistRows(findingsDoc);
  if (rows.length) return rows;
  if (isCloseoutModel(m)) return [];

  const kind = String(m.meta?.primaryKind || m.kind || '').toLowerCase();
  // primaryKind plus scan meta.checklistKinds (an API-test folder or nested Playwright suite in the diff).
  const checklistKinds = new Set(
    [kind, ...(Array.isArray(m.meta?.checklistKinds) ? m.meta.checklistKinds : [])]
      .map((k) => String(k || '').toLowerCase())
      .filter(Boolean)
  );
  const surfaces = new Set(
    (Array.isArray(m.meta?.surfaces) ? m.meta.surfaces : []).map((s) => String(s).toLowerCase())
  );
  const tools = new Set(
    [...(Array.isArray(m.meta?.stacks) ? m.meta.stacks : []), ...(m.meta?.techStack?.testTools || [])].map((s) =>
      String(s).toLowerCase()
    )
  );
  const kindMatch = (def) =>
    checklistKinds.size
      ? def.kinds.some((k) => checklistKinds.has(String(k).toLowerCase()))
      : !def.kinds.includes('api-testing');
  // A row shows when it has no kinds / surfaces, or its kinds match, or one of its surfaces changed;
  // a `tools` row also needs one of its tools in the detected stack.
  const defs = DEFAULT_REVIEW_CHECKLIST.filter((def) => {
    if (def.tools?.length && !def.tools.some((t) => tools.has(String(t).toLowerCase()))) return false;
    const hasKinds = Boolean(def.kinds?.length);
    const hasSurfaces = Boolean(def.surfaces?.length);
    if (!hasKinds && !hasSurfaces) return true;
    if (hasKinds && kindMatch(def)) return true;
    return hasSurfaces && def.surfaces.some((s) => surfaces.has(String(s).toLowerCase()));
  });

  return defs
    .map((def) => {
      const gate = String(def.gate || 'mandatory').toLowerCase();
      const hits = m.primary.filter((f) => {
        const fg = String(f.fixGate || '').toLowerCase();
        if (gate === 'mandatory' && fg !== 'mandatory') return false;
        if (gate === 'recommended' && fg === 'optional') return false;
        return findingMatchesChecklistRules(f, def.rules);
      });
      const mandatoryHits = hits.filter((f) => String(f.fixGate || '').toLowerCase() === 'mandatory');
      // Auto rows are not a verification: with no finding they read NO FINDINGS, not PASS. The reviewer confirms a
      // row by writing it into the findings JSON `checklist` (PASS / FAIL / N/A).
      let result = 'NO FINDINGS';
      let evidence = 'No open finding in this area — not confirmed row by row.';
      if (mandatoryHits.length) {
        result = 'FAIL';
        evidence = `${mandatoryHits.length} Mandatory — ${mandatoryHits
          .slice(0, 3)
          .map((f) => f.location || f.rule)
          .join('; ')}`;
      } else if (hits.length) {
        result = 'PASS';
        evidence = `${hits.length} Recommended/Optional — see report tables.`;
      } else if (!def.rules?.length || def.id === 'SCAN-1' || def.id === 'SCOPE-1' || def.id === 'TAG-1') {
        if (['SCAN-1', 'SCOPE-1', 'TAG-1'].includes(def.id)) result = 'PASS';
        if (def.id === 'TAG-1' && m.incomplete?.length) {
          result = 'FAIL';
          evidence = `${m.incomplete.length} finding(s) incomplete — no line, problem, recommendation, real code or high confidence.`;
        } else if (def.id === 'TAG-1') {
          evidence = 'Every finding has a fix gate, a line reference, a problem and a fix.';
        }
        evidence =
          def.id === 'SCAN-1' && m.mechanicalTotal
            ? `Scan: ${m.mechanicalTotal} mechanical hits (confirmed/dismissed in report).`
            : def.id === 'SCOPE-1'
              ? `Reviewable files: ${m.reviewableFiles}.`
              : evidence;
      }
      if (def.id === 'PR-1') {
        const ci = m.meta?.ciChecks;
        if (ci?.failed) {
          result = 'FAIL';
          evidence = `${ci.failed} failing: ${ci.failing.slice(0, 5).join(', ')}`;
        } else if (ci?.pending) {
          result = 'NO FINDINGS';
          evidence = `${ci.pending} check(s) still running — re-check before approving.`;
        } else if (ci) {
          result = 'PASS';
          evidence = `${ci.passed} passed${ci.skipped ? `, ${ci.skipped} skipped` : ''}.`;
        }
      }
      return { ...def, result, evidence };
    })
    .filter((row) => row.id !== 'PR-1' || m.meta?.ciChecks);
}

function findingBullet(f, gateKind) {
  const loc = f.location || '—';
  const title = f.title || f.problem || f.rule || 'finding';
  const sev = f.severity || '';
  const icon = gateKind === 'mandatory' ? '❌' : gateKind === 'recommended' ? '⚠️' : '◽';
  return `${icon} **${sev}** \`${loc}\` — ${title}`;
}

function checklistFailHint(item) {
  const ev = String(item.evidence || '').trim();
  const m = ev.match(/^\d+ Mandatory — (.+)$/);
  return m ? m[1] : ev.replace(/^Reviewed — /, '').slice(0, 120);
}

/**
 * PR-summary view of one checklist row. N/A rows are left out of the summary (the PDF/HTML
 * still lists them); NOT RUN is pending, not a failure. Only a real FAIL gets ❌.
 * @returns {{ icon: string, ok: boolean, hint: string } | null} null = omit from the summary
 */
function summaryChecklistMark(item) {
  const r = String(item.result || '')
    .trim()
    .toLowerCase()
    .replace(/[\s_-]+/g, ' ');
  if (/^(?:n\/?a|not applicable)$/.test(r)) return null;
  if (r === 'pass') return { icon: '✅', ok: true, hint: '' };
  if (r === 'no findings') return { icon: '☑️', ok: true, hint: '' };
  if (r === 'not run') return { icon: '⏳', ok: false, hint: checklistFailHint(item) };
  return { icon: '❌', ok: false, hint: checklistFailHint(item) };
}

/** True when a checklist row does not apply to this PR (N/A). Reports leave these rows out. */
function isNaRow(item) {
  return summaryChecklistMark(item) === null;
}

/** One line for the report body: how many N/A rows were left out of the checklist. */
function naOmittedNote(items, m) {
  const na = (items || []).filter(isNaRow).length;
  if (!na) return '';
  const kind = m?.meta?.primaryKind ? ` to this ${m.meta.primaryKind} PR` : '';
  return `${na} checklist rows do not apply${kind} (N/A) and are not listed.`;
}

function summaryNaLine(m) {
  const na = (m.reviewChecklist || []).filter(isNaRow).length;
  if (!na) return '';
  const kind = m.meta?.primaryKind ? ` to this ${m.meta.primaryKind} PR` : '';
  return `${na} checklist rows do not apply${kind} (N/A) and are not listed.`;
}

function buildPrDescriptionMarkdown(m) {
  const pdfName = m.pdfAttachmentName || 'review.pdf';
  const headShort = m.headCommit ? String(m.headCommit).slice(0, 8) : '—';
  const score = m.score ? `${m.score.total}/${m.score.max}` : '—';
  const sc = m.sevCounts;
  const gc = m.gateCounts;

  let md = `## Code review (kit)

**${m.mergeRecommendation}** · **${m.verdict || '—'}** · Score **${score}** (target ≥ ${m.score?.target ?? 85}) · Head \`${headShort}\`
**Critical ${sc.Critical}** · **High ${sc.High}** · **Medium ${sc.Medium}** · **Low ${sc.Low}** · Mandatory **${gc.mandatory}** · Recommended **${gc.recommended}** · Optional **${gc.optional}**

`;

  if (m.reviewChecklist?.length) {
    md += '### Checklist\n\n';
    for (const item of m.reviewChecklist) {
      const mark = summaryChecklistMark(item);
      if (!mark) continue;
      if (mark.ok) {
        let suffix = '';
        if (item.id === 'SCOPE-1') suffix = ` (${m.reviewableFiles} files)`;
        else if (item.id === 'SCAN-1' && m.mechanicalTotal) suffix = ` (${m.mechanicalTotal} hits triaged)`;
        md += `${mark.icon} **${item.group}** — ${item.item}${suffix}\n`;
      } else {
        md += `${mark.icon} **${item.group}** — ${item.item} — ${mark.hint}\n`;
      }
    }
    const naLine = summaryNaLine(m);
    if (naLine) md += `\n_${naLine}_\n`;
    md += '\n';
  }

  const mandatory = m.primary.filter((f) => String(f.fixGate || '').toLowerCase() === 'mandatory');
  const recommended = m.primary.filter((f) => String(f.fixGate || '').toLowerCase() === 'recommended');
  const optional = m.primary.filter((f) => String(f.fixGate || '').toLowerCase() === 'optional');

  md += '### Mandatory (must fix)\n\n';
  md += mandatory.length ? `${mandatory.map((f) => findingBullet(f, 'mandatory')).join('\n')}\n\n` : '✅ None\n\n';

  md += '### Recommended (waive with reason if merging)\n\n';
  md += recommended.length
    ? `${recommended.map((f) => findingBullet(f, 'recommended')).join('\n')}\n\n`
    : '✅ None\n\n';

  md += '### Optional\n\n';
  md += optional.length ? `${optional.map((f) => findingBullet(f, 'optional')).join('\n')}\n\n` : '✅ None\n\n';

  const notRun =
    Array.isArray(m.checksNotRun) && m.checksNotRun.length
      ? m.checksNotRun
      : ['Full Playwright suite on stage (side effects / accounts)', 'npm run lint / npx tsc --noEmit on this head'];
  md += '### Not run\n\n';
  for (const line of notRun) {
    md += `⏳ ${line}\n`;
  }
  md += `\n---\n\nAttach \`${pdfName}\`. **Details → PDF.**\n`;

  return md.trim() + '\n';
}

/** GitHub PR body fragment — paste from file (chat/terminal copy often strips `**` / `###`). */
function buildPrDescriptionGithubHtml(m) {
  const pdfName = m.pdfAttachmentName || 'review.pdf';
  const headShort = m.headCommit ? String(m.headCommit).slice(0, 8) : '—';
  const score = m.score ? `${m.score.total}/${m.score.max}` : '—';
  const sc = m.sevCounts;
  const gc = m.gateCounts;
  const e = esc;

  let html = `<h2>Code review (kit)</h2>
<p><strong>${e(m.mergeRecommendation)}</strong> · <strong>${e(m.verdict || '—')}</strong> · Score <strong>${e(score)}</strong> (target ≥ ${m.score?.target ?? 85}) · Head <code>${e(headShort)}</code></p>
<p><strong>Critical ${sc.Critical}</strong> · <strong>High ${sc.High}</strong> · <strong>Medium ${sc.Medium}</strong> · <strong>Low ${sc.Low}</strong> · Mandatory <strong>${gc.mandatory}</strong> · Recommended <strong>${gc.recommended}</strong> · Optional <strong>${gc.optional}</strong></p>
`;

  if (m.reviewChecklist?.length) {
    html += '<h3>Checklist</h3>\n<ul>\n';
    for (const item of m.reviewChecklist) {
      const mark = summaryChecklistMark(item);
      if (!mark) continue;
      let suffix = '';
      if (mark.ok && item.id === 'SCOPE-1') suffix = ` (${m.reviewableFiles} files)`;
      else if (mark.ok && item.id === 'SCAN-1' && m.mechanicalTotal) suffix = ` (${m.mechanicalTotal} hits triaged)`;
      const tail = mark.ok ? suffix : ` — ${e(mark.hint)}`;
      html += `<li>${mark.icon} <strong>${e(item.group)}</strong> — ${e(item.item)}${tail}</li>\n`;
    }
    html += '</ul>\n';
    const naLine = summaryNaLine(m);
    if (naLine) html += `<p><em>${e(naLine)}</em></p>\n`;
  }

  const section = (title, items, gateKind) => {
    let block = `<h3>${e(title)}</h3>\n`;
    if (!items.length) {
      block += '<p>✅ None</p>\n';
      return block;
    }
    block += '<ul>\n';
    for (const f of items) {
      const loc = f.location || '—';
      const label = f.title || f.problem || f.rule || 'finding';
      const sev = f.severity || '';
      const icon = gateKind === 'mandatory' ? '❌' : gateKind === 'recommended' ? '⚠️' : '◽';
      block += `<li>${icon} <strong>${e(sev)}</strong> <code>${e(loc)}</code> — ${e(label)}</li>\n`;
    }
    block += '</ul>\n';
    return block;
  };

  const mandatory = m.primary.filter((f) => String(f.fixGate || '').toLowerCase() === 'mandatory');
  const recommended = m.primary.filter((f) => String(f.fixGate || '').toLowerCase() === 'recommended');
  const optional = m.primary.filter((f) => String(f.fixGate || '').toLowerCase() === 'optional');

  html += section('Mandatory (must fix)', mandatory, 'mandatory');
  html += section('Recommended (waive with reason if merging)', recommended, 'recommended');
  html += section('Optional', optional, 'optional');

  const notRun =
    Array.isArray(m.checksNotRun) && m.checksNotRun.length
      ? m.checksNotRun
      : ['Full Playwright suite on stage (side effects / accounts)', 'npm run lint / npx tsc --noEmit on this head'];
  html += '<h3>Not run</h3>\n<ul>\n';
  for (const line of notRun) {
    html += `<li>⏳ ${e(line)}</li>\n`;
  }
  html += `</ul>\n<hr>\n<p>Attach <code>${e(pdfName)}</code>. <strong>Details → PDF.</strong></p>\n`;

  return html.trim() + '\n';
}

function buildModel(scan, findingsDoc, args, outBase = '') {
  const functional = findingsDoc?.reviewType === 'functional' || scan?.meta?.profile === 'functional';
  const reviewLabel = functional ? 'Functional verification' : 'Code review';
  const title =
    (findingsDoc && findingsDoc.title) ||
    (args.title && args.title !== true ? String(args.title) : null) ||
    (scan?.meta?.pr ? `${reviewLabel} — PR #${scan.meta.pr}` : `${reviewLabel} report`);

  const llmFindings = Array.isArray(findingsDoc?.findings) ? findingsDoc.findings : [];
  const mechanical = [];
  if (scan?.bySeverity) {
    for (const sev of ['Critical', 'High', 'Medium', 'Low']) {
      for (const m of scan.bySeverity[sev] || []) {
        mechanical.push({
          severity: sev,
          fixGate: m.fixGate || 'recommended',
          location: `${m.file}:${m.line}`,
          rule: m.rule,
          category: m.category || '',
          problem: m.hint || m.rule,
          recommendation: m.snippet ? `Code: ${m.snippet}` : '',
          confidence: 'medium',
          source: 'mechanical',
          snippet: m.snippet || ''
        });
      }
    }
  } else if (Array.isArray(scan?.mechanical)) {
    for (const m of scan.mechanical) {
      mechanical.push({
        severity: m.severity,
        fixGate: m.fixGate || 'recommended',
        location: `${m.file}:${m.line}`,
        rule: m.rule,
        category: m.category || '',
        problem: m.hint || m.rule,
        recommendation: m.snippet ? `Code: ${m.snippet}` : '',
        confidence: 'medium',
        source: 'mechanical',
        snippet: m.snippet || ''
      });
    }
  }

  for (const f of llmFindings) {
    const sev = String(f.severity ?? '').trim();
    if (sev && !/^(?:critical|high|medium|low)$/i.test(sev)) {
      console.warn(`Severity "${sev}" at ${f.location || f.file || 'unknown location'} → ${normalizeSeverity(sev)}`);
    }
  }
  // Normalise aliases and derive missing fix gates from severity (Critical / High → Mandatory); flag what is missing.
  const ranges = rangesFromScan(scan);
  const incomplete = [];
  const normalized = llmFindings.map((raw) => {
    const f = normalizeFinding(raw);
    const v = validateFinding(f, { ranges });
    if (v.errors.length) incomplete.push({ location: f.location || f.rule || '?', errors: v.errors });
    return f;
  });
  if (incomplete.length) {
    console.warn(
      `${incomplete.length} finding(s) are incomplete — fix the findings JSON (node scripts/write-findings.mjs validates it):`
    );
    for (const x of incomplete.slice(0, 20)) console.warn(`  ${x.location}: ${x.errors.join('; ')}`);
  }
  const confirmed = normalized.map((f) => ({
    // Any spelling ("high", "P1") counts; an unknown value counts as High, never as nothing.
    severity: normalizeSeverity(f.severity),
    fixGate: f.fixGate,
    location: f.location,
    rule: f.rule,
    category: f.category || '',
    problem: f.problem,
    recommendation: f.recommendation,
    confidence: f.confidence,
    source: 'confirmed',
    // LLM-written code/evidence may echo secrets — redact like scan snippets before rendering.
    snippet: redactSnippet(f.evidence || f.snippet || ''),
    whyItMatters: f.whyItMatters,
    currentCode: redactSnippet(f.currentCode),
    suggestedChange: redactSnippet(f.suggestedChange),
    reviewComment: redactSnippet(f.reviewComment || ''),
    title: f.title || '',
    waiver: f.waiver || ''
  }));

  const rawKind = String(findingsDoc?.kind || 'review').toLowerCase();
  const isCloseout = rawKind === 're-review' || rawKind === 'final' || rawKind === 'review-report';
  const kind = rawKind === 'review-report' ? 'final' : rawKind;
  // Prefer confirmed findings for charts when present; else mechanical.
  // Close-out (re-review / final): empty confirmed list means remaining issues are 0 (do not fall back to scan hits).
  const primary = isCloseout || confirmed.length ? confirmed : mechanical;

  const sevCounts = { Critical: 0, High: 0, Medium: 0, Low: 0 };
  const gateCounts = { mandatory: 0, recommended: 0, optional: 0 };
  for (const f of primary) {
    if (sevCounts[f.severity] !== null && sevCounts[f.severity] !== undefined) sevCounts[f.severity]++;
    const g = String(f.fixGate || '').toLowerCase();
    if (gateCounts[g] !== null && gateCounts[g] !== undefined) gateCounts[g]++;
  }

  const mechByRule = {};
  for (const m of mechanical) {
    const key = m.rule || 'unknown';
    mechByRule[key] = (mechByRule[key] || 0) + 1;
  }
  const mechRuleSummary = Object.entries(mechByRule)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 40)
    .map(([rule, count]) => ({ rule, count }));

  const commentSource = confirmed.length ? confirmed : primary;
  const comments = commentSource.filter(
    (f) => f.reviewComment || f.currentCode || f.suggestedChange || f.problem || f.recommendation
  );

  // Per-area breakdown, shown when findings carry a category (functional verification).
  const areaStatus = functionalAreaStatus(findingsDoc);
  const hasCategories = functional || primary.some((f) => f.category) || areaStatus.length > 0;
  const categories = hasCategories
    ? Object.entries(CATEGORY_LABELS).map(([key, label]) => {
        const rows = primary.filter((f) => f.category === key);
        const counts = { Critical: 0, High: 0, Medium: 0, Low: 0 };
        for (const f of rows) if (counts[f.severity] !== null && counts[f.severity] !== undefined) counts[f.severity]++;
        const item = areaStatus.find((c) => c.area === key || c.area === label);
        const gateOf = (f) => String(f.fixGate).toLowerCase();
        const mandatory = rows.filter((f) => gateOf(f) === 'mandatory').length;
        const recommended = rows.filter((f) => gateOf(f) === 'recommended').length;
        const status = item?.status || (mandatory ? 'fail' : recommended ? 'pass with fixes' : 'pass');
        return { key, label, counts, total: rows.length, mandatory, status, note: item?.note || '' };
      })
    : [];

  // Core / shared files from the scan, with the reviewer's verdict per file when findings.json has one.
  const coreReview = Array.isArray(findingsDoc?.coreChangeReview) ? findingsDoc.coreChangeReview : [];
  const core = scan?.coreChanges
    ? {
        note: scan.coreChanges.note || '',
        // Functional profile: helpers only one module imports — not shared, listed for awareness.
        moduleOwned: scan.coreChanges.moduleOwned || [],
        files: (scan.coreChanges.files || []).map((f) => {
          const r = coreReview.find((c) => c.path === f.path);
          return { ...f, verdict: r?.verdict || 'confirm with author', reviewNote: redactSnippet(r?.note || '') };
        })
      }
    : null;

  const computed = scoreAndMerge(sevCounts);
  const advice = mergeAdvice(sevCounts, confirmed);

  const model = {
    incomplete,
    title,
    reviewLabel,
    functional,
    categories,
    core,
    mechanicalOnly: !confirmed.length,
    prUrl: findingsDoc?.prUrl || args['pr-url'] || null,
    generatedAt: new Date().toISOString(),
    mergeRecommendation: findingsDoc?.mergeRecommendation || computed.mergeRecommendation,
    verdict: findingsDoc?.verdict || computed.verdict,
    actionHint: findingsDoc?.actionHint || advice.actionHint,
    waivers: advice.waivers,
    // The kit formula is the only score: a score typed into the findings JSON is ignored, so every report agrees.
    score: decorateScore(computed.score),
    summary: findingsDoc?.summary || '',
    meta: scan?.meta || {},
    reviewableFiles: scan?.meta?.reviewableFiles ?? scan?.reviewIndex?.length ?? '—',
    deletedFiles: scan?.meta?.deletedFiles ?? scan?.deletedIndex?.length ?? '—',
    sevCounts,
    gateCounts,
    confirmed,
    mechanical,
    primary,
    comments,
    mechRuleSummary,
    mechanicalTotal: mechanical.length,
    scanNotes: findingsDoc?.scanNotes || '',
    note: findingsDoc?.residualRisk || '',
    kind,
    headCommit: findingsDoc?.headCommit || scan?.meta?.head || '',
    previousFindings: Array.isArray(findingsDoc?.previousFindings) ? findingsDoc.previousFindings : [],
    checklist: reviewChecklistRows(findingsDoc),
    checksNotRun: Array.isArray(findingsDoc?.checksNotRun) ? findingsDoc.checksNotRun : null,
    outBase: outBase || '',
    pdfAttachmentName: outBase ? `${path.basename(outBase)}.pdf` : 'review.pdf'
  };

  model.reviewChecklist = resolveReviewChecklist(model, findingsDoc);
  model.prSummaryMarkdown = buildPrDescriptionMarkdown(model);
  model.prSummaryGithubHtml = buildPrDescriptionGithubHtml(model);
  return model;
}

function isCloseoutModel(m) {
  return m.kind === 're-review' || m.kind === 'final';
}

function phaseLabel(m) {
  if (m.kind === 'final') {
    return `Final report${m.headCommit ? ` · head ${esc(m.headCommit)}` : ''}`;
  }
  if (m.kind === 're-review') {
    return `Re-review${m.headCommit ? ` · head ${esc(m.headCommit)}` : ''}`;
  }
  return '';
}

function gatePill(gate) {
  const g = String(gate || '').toLowerCase();
  return `<span class="pill pill-${esc(g)}">${esc(gate || '')}</span>`;
}

function resultPill(result) {
  const r = String(result || '').trim();
  const key = r.toLowerCase().replace(/\s+/g, '_').replace(/\//g, '-');
  const cls = key === 'n-a' || key === 'na' ? 'n-a' : key;
  return `<span class="pill pill-${esc(cls)}">${esc(r)}</span>`;
}

function renderRemainingPresent(m) {
  if (!isCloseoutModel(m) && !m.checklist.length && !m.previousFindings.length) return '';
  const cells = ['Critical', 'High', 'Medium', 'Low']
    .map((s) => {
      const n = m.sevCounts[s] || 0;
      const present = n > 0;
      return `<div class="stat ${present ? 'present-yes' : 'present-no'}"><div class="k">${esc(s)} still present?</div><div class="v">${present ? `YES (${n})` : 'NO'}</div></div>`;
    })
    .join('');
  return `<h2 class="section">Remaining issues: is each severity still present on this commit?</h2>
    <div class="stats">${cells}</div>
    <p style="color:var(--muted);font-size:9pt;margin:0 0 12px">YES/NO uses confirmed remaining findings on this head, not dismissed mechanical scan hits.</p>`;
}

function renderPreviousFindings(m) {
  if (!m.previousFindings?.length) {
    if (!isCloseoutModel(m)) return '';
    return '<h2 class="section">Previous findings: fixed, partly fixed or still open?</h2><div class="empty-box">No previous findings JSON was supplied — skipped blocker verification.</div>';
  }
  const body = m.previousFindings
    .map(
      (f, i) => `<tr class="${i % 2 ? 'alt' : ''}">
      <td class="c-gate">${gatePill(f.fixGate || '')}</td>
      <td>${esc(f.severity || '')}</td>
      <td class="mono">${esc(f.location || '')}</td>
      <td>${esc(f.title || f.problem || '')}</td>
      <td>${resultPill(f.status || '')}</td>
      <td>${esc(f.evidence || '')}</td>
    </tr>`
    )
    .join('\n');
  return `<h2 class="section">Previous findings: fixed, partly fixed or still open?</h2>
    <div class="table-wrap">
    <table>
      <thead><tr>
        <th>Fix gate</th><th>Severity</th><th>Location</th><th>Finding</th><th>Status</th><th>Evidence</th>
      </tr></thead>
      <tbody>${body}</tbody>
    </table>
    </div>`;
}

function renderChecklistTable(items, title) {
  if (!items.length) return '';
  const pass = items.filter((i) => /^pass$/i.test(String(i.result || ''))).length;
  const fail = items.filter((i) => /^fail$/i.test(String(i.result || ''))).length;
  const none = items.filter((i) => /^no findings$/i.test(String(i.result || ''))).length;
  const notRun = items.filter((i) => /^not[\s_-]*run$/i.test(String(i.result || '').trim())).length;
  const body = items
    .map((i, idx) => {
      const isFail = /^fail$/i.test(String(i.result || ''));
      return `<tr class="${idx % 2 ? 'alt' : ''}${isFail ? ' fail' : ''}">
      <td class="mono">${esc(i.id || '')}</td>
      <td>${esc(i.group || '')}</td>
      <td>${esc(i.item || '')}</td>
      <td>${resultPill(i.result || '')}</td>
      <td>${esc(i.evidence || '')}</td>
    </tr>`;
    })
    .join('\n');
  return `<h2 class="section">${esc(title)}</h2>
    <p style="color:var(--muted);font-size:9pt;margin:0 0 8px">${items.length} items · PASS ${pass} · FAIL ${fail} · NO FINDINGS ${none} (not confirmed)${notRun ? ` · NOT RUN ${notRun}` : ''}</p>
    <div class="table-wrap">
    <table>
      <colgroup>
        <col style="width:10%"/><col style="width:12%"/><col style="width:36%"/>
        <col style="width:8%"/><col style="width:34%"/>
      </colgroup>
      <thead><tr>
        <th>ID</th><th>Group</th><th>Checklist item</th><th>Result</th><th>Evidence</th>
      </tr></thead>
      <tbody>${body}</tbody>
    </table>
    </div>`;
}

function renderChecklist(m) {
  const all = m.reviewChecklist?.length ? m.reviewChecklist : m.checklist;
  if (!all?.length) return '';
  const items = all.filter((i) => !isNaRow(i));
  const mandatory = items.filter((i) => String(i.gate || '').toLowerCase() === 'mandatory');
  const optional = items.filter((i) => String(i.gate || '').toLowerCase() !== 'mandatory');
  const note = naOmittedNote(all, m);
  return (
    renderChecklistTable(mandatory, 'Mandatory checks: standards every change must meet') +
    renderChecklistTable(optional, 'Recommended and optional checks') +
    (note ? `<p style="color:var(--muted);font-size:9pt;margin:4px 0 8px">${esc(note)}</p>` : '')
  );
}

/** Section heading per severity: what the level means for the merge. */
const SEVERITY_TITLES = {
  Critical: 'Critical findings: must be fixed before merge',
  High: 'High findings: fix, or merge only with a recorded waiver',
  Medium: 'Medium findings: should be fixed; do not block the merge',
  Low: 'Low findings: optional improvements'
};

function renderSeveritySections(m, sectionTable) {
  const empty = [];
  const parts = [];
  for (const s of ['Critical', 'High', 'Medium', 'Low']) {
    const rows = m.primary.filter((f) => f.severity === s);
    if (!rows.length) empty.push(`${s}: 0`);
    else {
      parts.push(`<h2 class="section ${s.toLowerCase()}">${esc(SEVERITY_TITLES[s])}</h2>${sectionTable(s)}`);
    }
  }
  if (empty.length) {
    parts.push(`<div class="empty-box">No findings at these levels: ${esc(empty.join(' · '))}</div>`);
  }
  return parts.join('\n');
}

function renderHtml(m) {
  const maxSev = Math.max(1, ...Object.values(m.sevCounts));
  const maxGate = Math.max(1, ...Object.values(m.gateCounts));
  const generatedLabel = new Date(m.generatedAt).toLocaleString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });

  const sevBars = ['Critical', 'High', 'Medium', 'Low']
    .map((s) => {
      const n = m.sevCounts[s];
      const pct = Math.round((n / maxSev) * 100);
      return `<div class="bar-row"><span class="bar-label">${esc(s)}</span><div class="bar-track"><div class="bar-fill sev-${s.toLowerCase()}" style="width:${pct}%"></div></div><span class="bar-n">${n}</span></div>`;
    })
    .join('');

  const gateBars = [
    ['mandatory', 'Mandatory'],
    ['recommended', 'Recommended'],
    ['optional', 'Optional']
  ]
    .map(([k, label]) => {
      const n = m.gateCounts[k];
      const pct = Math.round((n / maxGate) * 100);
      return `<div class="bar-row"><span class="bar-label">${esc(label)}</span><div class="bar-track"><div class="bar-fill gate-${k}" style="width:${pct}%"></div></div><span class="bar-n">${n}</span></div>`;
    })
    .join('');

  const pie = svgDonut(m.sevCounts);

  function sectionTable(severity) {
    const rows = m.primary.filter((f) => f.severity === severity);
    const tone = severity.toLowerCase();
    if (!rows.length) {
      return `<div class="empty-box"><strong>${esc(severity)}: 0</strong> — no ${esc(severity.toLowerCase())} findings.</div>`;
    }
    const body = rows
      .map(
        (f, i) => `<tr class="${i % 2 ? 'alt' : ''}">
      <td class="c-gate">${gatePill(f.fixGate)}</td>
      <td class="c-loc mono">${esc(f.location)}</td>
      <td class="c-rule">${esc(f.rule)}${f.category ? `<div class="cat">${esc(CATEGORY_LABELS[f.category] || f.category)}</div>` : ''}</td>
      <td class="c-prob">${esc(f.problem)}</td>
      <td class="c-rec">${esc(f.recommendation)}</td>
      <td class="c-conf">${esc(f.confidence)}</td>
    </tr>`
      )
      .join('\n');
    return `<div class="table-wrap sev-border-${tone}">
    <table>
      <colgroup>
        <col class="col-gate"/><col class="col-loc"/><col class="col-rule"/>
        <col class="col-prob"/><col class="col-rec"/><col class="col-conf"/>
      </colgroup>
      <thead><tr>
        <th>Fix gate</th>
        <th>Location</th>
        <th>Rule</th>
        <th>Problem</th>
        <th>Recommendation</th>
        <th>Confidence</th>
      </tr></thead>
      <tbody>${body}</tbody>
    </table>
    </div>`;
  }

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8"/>
<title>${esc(m.title)}</title>
<style>
  @page { size: A4 landscape; margin: 12mm 10mm; }
  :root {
    --ink: #111827;
    --muted: #4b5563;
    --line: #e5e7eb;
    --bg: #ffffff;
    --card: #ffffff;
    --head: #f3f4f6;
    --critical: #b42318;
    --high: #c4320a;
    --medium: #b54708;
    --low: #175cd3;
  }
  * { box-sizing: border-box; }
  html, body {
    margin: 0;
    padding: 0;
    background: var(--bg);
    color: var(--ink);
    font-family: "Segoe UI", Calibri, Arial, sans-serif;
    font-size: 10.5pt;
    line-height: 1.4;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }
  .page { width: 100%; max-width: 1120px; margin: 0 auto; padding: 8px 4px 16px; }
  h1, h2, h3, p, td, th, li, span, div { text-align: left; }
  header.hero {
    background: #0f2744;
    color: #fff;
    border-radius: 8px;
    padding: 18px 20px;
    margin-bottom: 14px;
  }
  header.hero h1 {
    margin: 0 0 6px;
    font-size: 18pt;
    font-weight: 700;
    letter-spacing: -0.01em;
  }
  header.hero p { margin: 3px 0; font-size: 9.5pt; opacity: 0.92; word-break: normal; }
  header.hero .url { word-break: break-all; }
  header.hero a { color: #dbeafe; text-decoration: none; }
  .badge-row { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin-top: 10px; }
  .badge {
    display: inline-block;
    margin-top: 0;
    padding: 5px 12px;
    border-radius: 4px;
    font-weight: 700;
    font-size: 9.5pt;
  }
  .badge.warn { background: #fef3f2; color: #b42318; }
  .badge.mid { background: #fffaeb; color: #b54708; }
  .badge.ok { background: #ecfdf3; color: #027a48; }
  .score-red { color: #b42318; font-weight: 700; }
  .score-yellow { color: #b54708; font-weight: 700; }
  .score-green { color: #027a48; font-weight: 700; }
  .grid { display: grid; grid-template-columns: 1.15fr 0.85fr; gap: 12px; margin-bottom: 12px; }
  .card {
    background: var(--card);
    border: 1px solid var(--line);
    border-radius: 8px;
    padding: 12px 14px;
  }
  .card h2 { margin: 0 0 10px; font-size: 11pt; font-weight: 700; }
  .summary-card p { margin: 0; font-size: 10pt; }
  .stats { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin-bottom: 12px; }
  .stat {
    border: 1px solid var(--line);
    border-radius: 8px;
    padding: 10px 12px;
    background: #fafafa;
  }
  .stat .k { color: var(--muted); font-size: 8.5pt; text-transform: uppercase; letter-spacing: 0.04em; }
  .stat .v { font-size: 16pt; font-weight: 700; margin-top: 2px; }
  .bar-row {
    display: grid;
    grid-template-columns: 88px 1fr 28px;
    gap: 8px;
    align-items: center;
    margin: 5px 0;
  }
  .bar-label { font-size: 9.5pt; font-weight: 600; }
  .bar-n { font-size: 9.5pt; font-weight: 700; }
  .bar-track { height: 9px; background: #eef2f6; border-radius: 999px; overflow: hidden; }
  .bar-fill { height: 100%; border-radius: 999px; }
  .sev-critical { background: var(--critical); }
  .sev-high { background: var(--high); }
  .sev-medium { background: var(--medium); }
  .sev-low { background: var(--low); }
  .gate-mandatory { background: #b42318; }
  .gate-recommended { background: #b54708; }
  .gate-optional { background: #175cd3; }
  .chart-wrap { display: flex; justify-content: flex-start; align-items: center; min-height: 160px; }
  h2.section {
    margin: 16px 0 8px;
    font-size: 12pt;
    font-weight: 700;
    padding: 6px 0 6px 10px;
    border-left: 4px solid #2e86ab;
    page-break-after: avoid;
    break-after: avoid;
  }
  h2.section.critical { border-left-color: var(--critical); }
  h2.section.high { border-left-color: var(--high); }
  h2.section.medium { border-left-color: var(--medium); }
  h2.section.low { border-left-color: var(--low); }
  .empty-box {
    border: 1px dashed var(--line);
    border-radius: 8px;
    padding: 10px 12px;
    color: var(--muted);
    background: #fafafa;
    margin-bottom: 8px;
  }
  .table-wrap {
    border: 1px solid var(--line);
    border-radius: 8px;
    overflow: hidden;
    background: #fff;
    margin-bottom: 10px;
    page-break-inside: auto;
  }
  .sev-border-critical { border-top: 3px solid var(--critical); }
  .sev-border-high { border-top: 3px solid var(--high); }
  .sev-border-medium { border-top: 3px solid var(--medium); }
  .sev-border-low { border-top: 3px solid var(--low); }
  table {
    width: 100%;
    border-collapse: collapse;
    table-layout: fixed;
  }
  thead { display: table-header-group; }
  tr { page-break-inside: avoid; break-inside: avoid; }
  col.col-gate { width: 11%; }
  col.col-loc { width: 20%; }
  col.col-rule { width: 12%; }
  col.col-prob { width: 26%; }
  col.col-rec { width: 23%; }
  col.col-conf { width: 8%; }
  th, td {
    text-align: left !important;
    vertical-align: top;
    padding: 7px 8px;
    border-bottom: 1px solid var(--line);
    overflow-wrap: anywhere;
    word-break: break-word;
    hyphens: auto;
  }
  th {
    background: var(--head);
    font-size: 8pt;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.03em;
    color: var(--muted);
  }
  tr.alt td { background: #fafbfc; }
  .mono {
    font-family: Consolas, "Courier New", monospace;
    font-size: 8.5pt;
  }
  .pill {
    display: inline-block;
    padding: 2px 7px;
    border-radius: 999px;
    font-size: 8pt;
    font-weight: 700;
    text-transform: capitalize;
    white-space: nowrap;
  }
  .pill-mandatory { background: #fef3f2; color: #b42318; }
  .pill-recommended { background: #fffaeb; color: #b54708; }
  .pill-optional { background: #eff8ff; color: #175cd3; }
  .pill-pass { background: #ecfdf3; color: #027a48; text-transform: uppercase; }
  .pill-fail { background: #fef3f2; color: #b42318; text-transform: uppercase; }
  .pill-n-a { background: #f3f4f6; color: #4b5563; text-transform: uppercase; }
  .pill-no_findings { background: #eff8ff; color: #175cd3; text-transform: uppercase; }
  .pill-fully_fixed { background: #ecfdf3; color: #027a48; }
  .pill-partial { background: #fffaeb; color: #b54708; }
  .pill-still_open { background: #fef3f2; color: #b42318; }
  .pill-not_valid { background: #f3f4f6; color: #4b5563; }
  /* Core / shared file verdicts: red = act, amber = answer, soft green = no action. */
  .verdict {
    display: inline-block;
    padding: 2px 8px;
    border-radius: 999px;
    font-size: 8pt;
    font-weight: 700;
    white-space: nowrap;
    print-color-adjust: exact;
    -webkit-print-color-adjust: exact;
  }
  .verdict-unexpected { background: #b42318; color: #ffffff; }
  .verdict-confirm-with-author { background: #f79009; color: #1f1300; }
  .verdict-intended { background: #d1fadf; color: #05603a; }
  .verdict-unknown { background: #f3f4f6; color: #4b5563; }
  .verdict-legend { font-size: 8.5pt; color: var(--muted); margin: 0 0 10px; }
  .verdict-legend div { margin: 3px 0; }
  .verdict-legend .verdict { min-width: 118px; text-align: center; margin-right: 6px; }
  .present-yes .v { color: #b42318; }
  .present-no .v { color: #027a48; }
  .comment-card {
    border: 1px solid var(--line);
    border-radius: 8px;
    padding: 12px 14px;
    margin: 0 0 12px;
    background: #fff;
    break-inside: avoid;
    page-break-inside: avoid;
  }
  .comment-card h3 {
    margin: 0 0 8px;
    font-size: 11.5pt;
  }
  .comment-meta { color: var(--muted); font-size: 9pt; margin: 0 0 8px; }
  .comment-card pre {
    text-align: left;
    white-space: pre-wrap;
    word-break: break-word;
    background: #0b1220;
    color: #e5e7eb;
    border-radius: 6px;
    padding: 10px 12px;
    font-size: 8.5pt;
    line-height: 1.35;
    margin: 6px 0 10px;
    font-family: Consolas, "Cascadia Mono", monospace;
  }
  .comment-card .label {
    font-weight: 700;
    font-size: 9pt;
    color: var(--muted);
    margin-top: 6px;
  }
  pre.pr-summary-md {
    text-align: left;
    white-space: pre-wrap;
    word-break: break-word;
    background: #f8fafc;
    border: 1px solid var(--line);
    border-radius: 6px;
    padding: 12px 14px;
    font-size: 8.5pt;
    line-height: 1.45;
    margin: 0;
    font-family: Consolas, "Cascadia Mono", monospace;
    max-height: none;
  }
  .code-pair { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
  .code-pair .label { margin-top: 0; }
  tr.fail td { background: #fef3f2; }
  .rule-table td, .rule-table th { font-size: 9pt; }
  .cat { color: var(--muted); font-size: 8pt; margin-top: 2px; }
  pre.core-lines {
    white-space: pre-wrap; word-break: break-word; background: #f6f8fa; color: var(--ink);
    border-radius: 4px; padding: 6px 8px; margin: 6px 0 0; font-size: 7.5pt;
    font-family: Consolas, "Cascadia Mono", monospace;
  }
  .status { font-weight: 700; text-transform: uppercase; font-size: 8.5pt; }
  .status-fail { color: #b42318; }
  .status-pass-with-fixes { color: #b54708; }
  .status-pass { color: #027a48; }
  .status-n-a { color: var(--muted); }
  footer {
    margin-top: 14px;
    padding-top: 8px;
    border-top: 1px solid var(--line);
    color: var(--muted);
    font-size: 8.5pt;
  }
  @media print {
    body { background: #fff; }
    .page { max-width: none; padding: 0; }
    header.hero, .stats, .grid { break-inside: avoid; page-break-inside: avoid; }
    .card, .comment-card { break-inside: auto; page-break-inside: auto; }
    h2.section { break-after: avoid; }
  }
</style>
</head>
<body>
  <div class="page">
    <header class="hero">
      <h1>${esc(m.title)}</h1>
      <p>Generated ${esc(generatedLabel)}</p>
      ${m.prUrl ? `<p class="url"><a href="${esc(m.prUrl)}">${esc(m.prUrl)}</a></p>` : ''}
      ${phaseLabel(m) ? `<p>${phaseLabel(m)}</p>` : ''}
      <div class="badge-row">
      <div class="badge ${/DO NOT MERGE/i.test(m.mergeRecommendation) ? 'warn' : /WAIVER/i.test(m.mergeRecommendation) ? 'mid' : 'ok'}">
        ${esc(m.mergeRecommendation)}${m.verdict ? ` · ${esc(m.verdict)}` : ''}
      </div>
      ${
        m.score
          ? `<div class="badge ${esc(m.score.badgeClass || scoreBadgeClass(m.score.total))}">Score ${m.score.total}/${m.score.max} · target ${m.score.target}</div>`
          : ''
      }
      </div>
      ${m.actionHint ? `<p>${esc(m.actionHint)}</p>` : ''}
    </header>

    ${
      m.mechanicalOnly && m.primary.length
        ? '<div class="empty-box" style="margin-bottom:12px"><strong>Mechanical scan only</strong> — these hits are not reviewer-confirmed; some are false positives. Run the review command for confirmed findings.</div>'
        : ''
    }

    ${
      m.summary
        ? `<div class="card summary-card" style="margin-bottom:12px"><h2>Summary: what changed and the overall result</h2><p>${esc(m.summary)}</p></div>`
        : ''
    }

    ${
      m.incomplete?.length
        ? `<div class="empty-box" style="margin-bottom:12px;border-color:#f5b7b1;background:#fdecea"><strong>${m.incomplete.length} finding(s) are incomplete</strong> — missing a line number, problem, recommendation, real code or high confidence. Treat this report as a draft until the findings JSON is fixed.<br>${m.incomplete
            .slice(0, 8)
            .map((x) => `<span class="mono">${esc(x.location)}</span>: ${esc(x.errors.join('; '))}`)
            .join('<br>')}</div>`
        : ''
    }

    ${renderCategories(m)}

    <div class="grid">
      <div class="card">
        <h2>Findings by severity</h2>
        ${sevBars}
        <h2 style="margin-top:14px">Findings by fix gate (what must be fixed)</h2>
        ${gateBars}
      </div>
      <div class="card">
        <h2>Share of findings by severity</h2>
        <div class="chart-wrap">${pie}</div>
      </div>
    </div>
    ${
      m.score
        ? `<p style="color:var(--muted);font-size:9pt;margin:0 0 12px"><strong>Score:</strong> <span class="score-${esc(m.score.band || scoreBand(m.score.total))}">${m.score.total}/${m.score.max}</span> (${esc(m.score.formula)}; &lt;75 red · 75–84 yellow · 85–100 green)${m.score.capped?.length ? ` · ${esc(m.score.capped.join(' · '))}` : ''}</p>`
        : ''
    }

    ${renderRemainingPresent(m)}
    ${renderPreviousFindings(m)}
    ${renderChecklist(m)}

    ${renderSeveritySections(m, sectionTable)}
    ${renderWaivers(m)}

    ${renderCoreChanges(m)}

    <h2 class="section">Review scope at a glance</h2>
    <div class="stats">
      <div class="stat"><div class="k">Files reviewed</div><div class="v">${esc(String(m.reviewableFiles))}</div></div>
      <div class="stat"><div class="k">Files deleted</div><div class="v">${esc(String(m.deletedFiles))}</div></div>
      <div class="stat"><div class="k">Confirmed findings</div><div class="v">${m.confirmed.length || m.primary.length}</div></div>
      <div class="stat"><div class="k">Mandatory fixes</div><div class="v">${m.gateCounts.mandatory}</div></div>
    </div>

    <h2 class="section">Review comments: each issue with current code and suggested fix (copy-paste ready)</h2>
    ${renderComments(m.comments)}

    ${
      m.scanNotes
        ? `<h2 class="section">Automated scan: hits confirmed or dismissed by the reviewer</h2><div class="card summary-card"><p>${esc(m.scanNotes)}</p></div>`
        : ''
    }

    ${renderMechSummary(m)}

    ${
      m.note
        ? `<h2 class="section">Residual risk: not checked, or needs follow-up</h2><div class="card summary-card"><p>${esc(m.note)}</p></div>`
        : ''
    }

    <footer>
      Code review kit · ${esc(m.reviewLabel)}${phaseLabel(m) ? ` · ${phaseLabel(m)}` : ''} · full tables + copy-paste comments with code · landscape A4 · attach to PR as needed
    </footer>
  </div>
</body>
</html>`;
}

function waiverLine(f) {
  const w = f?.waiver;
  if (!w) return '';
  const text = typeof w === 'string' ? w : [w.owner || w.by, w.reason || w.text].filter(Boolean).join(' — ');
  if (!text) return '';
  return `<p><strong>Waiver:</strong> ${esc(text)}</p>`;
}

function renderWaivers(m) {
  if (!m.waivers?.length) return '';
  const items = m.waivers
    .map(
      (w) =>
        `<li><span class="mono">${esc(w.location || '')}</span>${w.title ? ` — ${esc(w.title)}` : ''}: ${esc(w.waiver)}</li>`
    )
    .join('');
  return `<div class="card summary-card" style="margin-bottom:12px"><h2>Waivers: High findings left in with a recorded reason and owner</h2><ul style="margin:0;padding-left:18px">${items}</ul></div>`;
}

function renderCodePair(f) {
  const left = f.currentCode ? `<div><div class="label">Current code</div><pre>${esc(f.currentCode)}</pre></div>` : '';
  const right = f.suggestedChange
    ? `<div><div class="label">Suggested change</div><pre>${esc(f.suggestedChange)}</pre></div>`
    : '';
  if (!left && !right) return '';
  return `<div class="code-pair">${left}${right}</div>`;
}

function renderComments(comments) {
  if (!comments?.length) {
    return '<div class="empty-box">No remaining findings with issue/fix text — add <code>currentCode</code> and <code>suggestedChange</code> on remaining findings.</div>';
  }
  const byGate = { mandatory: [], recommended: [], optional: [], other: [] };
  for (const c of comments) {
    const g = String(c.fixGate || '').toLowerCase();
    if (byGate[g]) byGate[g].push(c);
    else byGate.other.push(c);
  }
  const blocks = [];
  for (const [gate, list] of Object.entries(byGate)) {
    if (!list.length) continue;
    blocks.push(`<h3 style="margin:12px 0 8px;text-transform:capitalize">${esc(gate)}</h3>`);
    for (const f of list) {
      const heading = f.title || `[${f.severity}][${f.fixGate}] ${f.rule || 'finding'} — ${f.location || ''}`.trim();
      const why = f.whyItMatters ? `<p><strong>Why it matters:</strong> ${esc(f.whyItMatters)}</p>` : '';
      const rec =
        !f.suggestedChange && f.recommendation ? `<p><strong>Suggested fix:</strong> ${esc(f.recommendation)}</p>` : '';
      const gh = f.reviewComment ? `<div class="label">GitHub comment</div><pre>${esc(f.reviewComment)}</pre>` : '';
      blocks.push(
        `<div class="comment-card">
  <h3>${esc(heading)}</h3>
  <p class="comment-meta"><strong>File:</strong> <span class="mono">${esc(f.location)}</span>
  · <strong>Rule:</strong> ${esc(f.rule)}
  · <strong>Confidence:</strong> ${esc(f.confidence)}</p>
  <p><strong>Issue:</strong> ${esc(f.problem)}</p>
  ${why}
  ${waiverLine(f)}
  ${renderCodePair(f)}
  ${rec}
  ${gh}
</div>`
      );
    }
  }
  return blocks.join('\n');
}

function statusClass(status) {
  return `status status-${String(status || '')
    .toLowerCase()
    .replace(/[^a-z]+/g, '-')}`;
}

function renderCategories(m) {
  if (!m.categories?.length) return '';
  const rows = m.categories
    .map(
      (c, i) => `<tr class="${i % 2 ? 'alt' : ''}">
      <td><strong>${esc(c.label)}</strong></td>
      <td><span class="${statusClass(c.status)}">${esc(c.status)}</span></td>
      <td>${c.counts.Critical}</td><td>${c.counts.High}</td><td>${c.counts.Medium}</td><td>${c.counts.Low}</td>
      <td>${c.mandatory}</td>
      <td>${esc(c.note)}</td>
    </tr>`
    )
    .join('');
  return `<h2 class="section">Verification areas: result for each functional area</h2>
  <div class="table-wrap"><table class="rule-table">
    <colgroup><col style="width:18%"/><col style="width:12%"/><col style="width:6%"/><col style="width:6%"/><col style="width:6%"/><col style="width:6%"/><col style="width:11%"/><col style="width:35%"/></colgroup>
    <thead><tr><th>Area</th><th>Status</th><th>Crit</th><th>High</th><th>Med</th><th>Low</th><th>Mandatory</th><th>Note</th></tr></thead>
    <tbody>${rows}</tbody>
  </table></div>`;
}

function coreApiChanges(f) {
  return [
    ...(f.removedExports || []).map(
      (e) => `removed ${e.name} — ${e.referencedIn} ref(s)${e.files?.length ? `: ${e.files.join(', ')}` : ''}`
    ),
    ...(f.changedSignatures || []).map(
      (e) => `changed ${e.name} — ${e.referencedIn} ref(s)${e.files?.length ? `: ${e.files.join(', ')}` : ''}`
    )
  ];
}

/** Reviewer verdict per core / shared file: label, meaning and what the author does. */
const CORE_VERDICTS = [
  {
    key: 'unexpected',
    label: 'Unexpected',
    meaning:
      'Looks unrelated to the PR, or changes behaviour other modules rely on (workers, timeouts, retries, baseURL, saved logins, login steps, env names, logger format, fixture scope).',
    action: 'Revert it, or justify it in the PR.'
  },
  {
    key: 'confirm with author',
    label: 'Confirm with author',
    meaning: 'The diff does not show whether the change is deliberate.',
    action: 'Reply with one line: intended because …, or accident, will revert.'
  },
  {
    key: 'intended',
    label: 'Intended',
    meaning: "Fits the PR's purpose; existing callers keep their behaviour.",
    action: 'Nothing, unless the author disagrees.'
  }
];

/** Markdown has no colour; these markers match the PDF pills (red / amber / green). */
const MD_VERDICT_MARK = { unexpected: '🔴', 'confirm with author': '🟠', intended: '🟢' };

function coreVerdict(v) {
  const key = String(v || '')
    .trim()
    .toLowerCase();
  return CORE_VERDICTS.find((d) => d.key === key) || null;
}

function verdictPill(v) {
  const d = coreVerdict(v);
  const cls = d ? d.key.replace(/\s+/g, '-') : 'unknown';
  return `<span class="verdict verdict-${cls}">${esc(d ? d.label : v || 'not reviewed')}</span>`;
}

function renderCoreChanges(m) {
  if (!m.core) return '';
  const legend = `<div class="verdict-legend">${CORE_VERDICTS.map(
    (d) => `<div>${verdictPill(d.key)} ${esc(d.meaning)} <em>${esc(d.action)}</em></div>`
  ).join('')}</div>`;
  const intro = `<p style="color:var(--muted);font-size:9pt;margin:0 0 8px">Changes to framework core, configuration, env, auth / login and shared helpers. The reviewer marks each one; the author answers every <strong>Unexpected</strong> and <strong>Confirm with author</strong> row before merge. These verdicts do not change the score.</p>${legend}`;
  const owned = m.core.moduleOwned?.length
    ? `<p style="color:var(--muted);font-size:9pt;margin:8px 0 0"><strong>Module-owned (not shared, no confirmation needed):</strong> ${m.core.moduleOwned
        .map((f) => `<span class="mono">${esc(f.path)}</span> (${esc(f.module)}, ${f.importedBy} importer(s))`)
        .join(' · ')}</p>`
    : '';
  if (!m.core.files.length) {
    return `<h2 class="section">Core &amp; shared file changes: author to confirm each is intended</h2><div class="empty-box">${esc(m.core.note || 'No core, config, env, auth or shared-helper files changed.')}</div>${owned}`;
  }
  const rows = m.core.files
    .map((f, i) => {
      const api = coreApiChanges(f);
      const lines = [
        ...(f.keyLines?.removed || []).map((l) => `- ${l}`),
        ...(f.keyLines?.added || []).map((l) => `+ ${l}`)
      ];
      return `<tr class="${i % 2 ? 'alt' : ''}">
      <td><span class="${statusClass(f.risk === 'high' ? 'fail' : 'pass with fixes')}">${esc(f.risk)}</span></td>
      <td class="mono">${esc(f.path)}<div class="cat">${esc(f.areaLabel)} · ${esc(f.status)} · +${f.additions}/-${f.deletions} · imported by ${f.importedBy ?? '—'}</div></td>
      <td>${esc(f.check)}${api.length ? `<div class="cat"><strong>API:</strong> ${esc(api.join(' · '))}</div>` : ''}${lines.length ? `<pre class="core-lines">${esc(lines.join('\n'))}</pre>` : ''}</td>
      <td>${verdictPill(f.verdict)}${f.reviewNote ? `<div class="cat">${esc(f.reviewNote)}</div>` : ''}</td>
    </tr>`;
    })
    .join('');
  return `<h2 class="section">Core &amp; shared file changes: author to confirm each is intended</h2>${intro}
  <div class="table-wrap"><table class="rule-table">
    <colgroup><col style="width:7%"/><col style="width:25%"/><col style="width:48%"/><col style="width:20%"/></colgroup>
    <thead><tr><th>Risk</th><th>File</th><th>What to confirm</th><th>Review</th></tr></thead>
    <tbody>${rows}</tbody>
  </table></div>${owned}`;
}

/** Same content as the HTML, as GitHub-flavoured markdown (left-aligned tables) to paste or attach. */
// eslint-disable-next-line no-unused-vars -- Markdown report renderer, kept though nothing calls it yet
function renderMarkdown(m) {
  const cell = (s) =>
    String(s ?? '')
      .replace(/\r?\n/g, ' ')
      .replace(/\|/g, '\\|');
  const fence = (code) => {
    const text = String(code ?? '').replace(/\s+$/, '');
    const ticks = /```/.test(text) ? '````' : '```';
    return `${ticks}ts\n${text}\n${ticks}`;
  };
  const out = [];
  out.push(`# ${m.title}`, '');
  out.push(`Generated ${new Date(m.generatedAt).toISOString().slice(0, 16).replace('T', ' ')} UTC`);
  if (m.prUrl) out.push('', m.prUrl);
  out.push('');
  out.push(
    `**${m.mergeRecommendation}**${m.verdict ? ` · **${m.verdict}**` : ''}${m.score ? ` · **Score: ${m.score.total} / ${m.score.max}** (target ${m.score.target})` : ''}`
  );
  out.push('');
  if (m.mechanicalOnly && m.primary.length) {
    out.push('> Mechanical scan only — hits are not reviewer-confirmed; some are false positives.', '');
  }
  if (m.summary) out.push('## Summary: what changed and the overall result', '', m.summary, '');

  if (m.categories?.length) {
    out.push('## Verification areas: result for each functional area', '');
    out.push('| Area | Status | Critical | High | Medium | Low | Mandatory | Note |');
    out.push('|:-----|:-------|---------:|-----:|-------:|----:|----------:|:-----|');
    for (const c of m.categories) {
      out.push(
        `| ${c.label} | ${c.status} | ${c.counts.Critical} | ${c.counts.High} | ${c.counts.Medium} | ${c.counts.Low} | ${c.mandatory} | ${cell(c.note)} |`
      );
    }
    out.push('');
  }

  out.push('## Findings by severity and fix gate', '');
  out.push('| Severity | Count | Fix gate | Count | What the fix gate means |');
  out.push('|:---------|------:|:---------|------:|:------------------------|');
  out.push(
    `| Critical | ${m.sevCounts.Critical} | Mandatory | ${m.gateCounts.mandatory} | Expected fix. Critical blocks the merge; a High may stay only with a recorded waiver |`
  );
  out.push(
    `| High | ${m.sevCounts.High} | Recommended | ${m.gateCounts.recommended} | Should be fixed soon; does not block the merge |`
  );
  out.push(`| Medium | ${m.sevCounts.Medium} | Optional | ${m.gateCounts.optional} | Non-blocking improvement |`);
  out.push(`| Low | ${m.sevCounts.Low} | | | |`);
  out.push('');

  const allChecklist = m.reviewChecklist?.length ? m.reviewChecklist : m.checklist;
  if (allChecklist?.length) {
    const checklist = allChecklist.filter((i) => !isNaRow(i));
    const isMandatory = (i) => String(i.gate || '').toLowerCase() === 'mandatory';
    const groups = [
      ['Mandatory checks: standards every change must meet', checklist.filter(isMandatory)],
      ['Recommended and optional checks', checklist.filter((i) => !isMandatory(i))]
    ];
    const note = naOmittedNote(allChecklist, m);
    if (note) out.push(`_${note}_`, '');
    for (const [title, items] of groups) {
      if (!items.length) continue;
      out.push(`## ${title}`, '');
      out.push('| ID | Group | Check | Result | Evidence |', '|:---|:------|:------|:-------|:---------|');
      for (const i of items) {
        out.push(`| ${cell(i.id)} | ${cell(i.group)} | ${cell(i.item)} | ${cell(i.result)} | ${cell(i.evidence)} |`);
      }
      out.push('');
    }
  }

  const emptySeverities = [];
  for (const sev of ['Critical', 'High', 'Medium', 'Low']) {
    const rows = m.primary.filter((f) => f.severity === sev);
    if (!rows.length) {
      emptySeverities.push(`${sev}: 0`);
      continue;
    }
    out.push(`## ${SEVERITY_TITLES[sev]}`, '');
    out.push('| Fix gate | Location | Rule | Problem | Recommendation | Confidence |');
    out.push('|:---------|:---------|:-----|:--------|:---------------|:-----------|');
    for (const f of rows) {
      const rule = f.category ? `${f.rule} (${CATEGORY_LABELS[f.category] || f.category})` : f.rule;
      out.push(
        `| ${cell(f.fixGate)} | \`${cell(f.location)}\` | ${cell(rule)} | ${cell(f.problem)} | ${cell(f.recommendation)} | ${cell(f.confidence)} |`
      );
    }
    out.push('');
  }
  if (emptySeverities.length) out.push(`**No findings at these levels:** ${emptySeverities.join(' · ')}`, '');

  if (m.core) {
    out.push('## Core & shared file changes: author to confirm each is intended', '');
    if (!m.core.files.length) {
      out.push(`_${m.core.note || 'No core, config, env, auth or shared-helper files changed.'}_`, '');
    } else {
      out.push(
        'Changes to framework core, configuration, env, auth / login and shared helpers. The reviewer marks each one; the author answers every **Unexpected** and **Confirm with author** row before merge. These verdicts do not change the score.',
        ''
      );
      out.push('| Verdict | Meaning | What the author does |', '|:--------|:--------|:---------------------|');
      for (const d of CORE_VERDICTS) {
        out.push(`| ${MD_VERDICT_MARK[d.key]} **${d.label}** | ${cell(d.meaning)} | ${cell(d.action)} |`);
      }
      out.push('');
      out.push('| Risk | File | Area | +/- | Imported by | Review | What to confirm |');
      out.push('|:-----|:-----|:-----|:----|:------------|:-------|:----------------|');
      for (const f of m.core.files) {
        const d = coreVerdict(f.verdict);
        const label = d ? `${MD_VERDICT_MARK[d.key]} **${d.label}**` : f.verdict || 'not reviewed';
        const review = f.reviewNote ? `${label} — ${f.reviewNote}` : label;
        out.push(
          `| ${f.risk} | \`${cell(f.path)}\` | ${cell(f.areaLabel)} | +${f.additions}/-${f.deletions} | ${f.importedBy ?? '—'} | ${cell(review)} | ${cell(f.check)} |`
        );
      }
      out.push('');
      for (const f of m.core.files) {
        const api = coreApiChanges(f);
        const lines = [
          ...(f.keyLines?.removed || []).map((l) => `- ${l}`),
          ...(f.keyLines?.added || []).map((l) => `+ ${l}`)
        ];
        if (!api.length && !lines.length) continue;
        out.push(`**\`${f.path}\`**`);
        for (const a of api) out.push(`- ${a}`);
        if (lines.length) out.push('', '```diff', ...lines, '```');
        out.push('');
      }
    }
    if (m.core.moduleOwned?.length) {
      out.push(
        `**Module-owned (not shared, no confirmation needed):** ${m.core.moduleOwned
          .map((f) => `\`${cell(f.path)}\` (${f.module}, ${f.importedBy} importer(s))`)
          .join(' · ')}`,
        ''
      );
    }
  }

  out.push('## Review scope at a glance', '');
  out.push(
    `Files reviewed: ${m.reviewableFiles} · Files deleted: ${m.deletedFiles} · Confirmed findings: ${m.confirmed.length || m.primary.length} · Mandatory fixes: ${m.gateCounts.mandatory}`,
    ''
  );

  out.push('## Review comments: each issue with current code and suggested fix (copy-paste ready)', '');
  if (!m.comments.length) out.push('_No detailed review comments in findings.json._', '');
  for (const gate of ['mandatory', 'recommended', 'optional']) {
    const list = m.comments.filter((c) => String(c.fixGate).toLowerCase() === gate);
    if (!list.length) continue;
    out.push(`### ${gate[0].toUpperCase()}${gate.slice(1)}`, '');
    for (const f of list) {
      if (f.reviewComment) {
        out.push(f.reviewComment, '');
        continue;
      }
      out.push(`#### ${f.title || `[${f.severity}][${f.fixGate}] ${f.rule}`}`);
      out.push(`**File:** \`${f.location}\` · **Rule:** ${f.rule} · **Confidence:** ${f.confidence}`, '');
      out.push(`**Issue:** ${f.problem}`);
      if (f.whyItMatters) out.push(`**Why it matters:** ${f.whyItMatters}`);
      out.push('');
      if (f.currentCode) out.push('**Current code:**', fence(f.currentCode), '');
      if (f.suggestedChange) out.push('**Suggested change:**', fence(f.suggestedChange), '');
      else if (f.recommendation) out.push(`**Recommendation:** ${f.recommendation}`, '');
    }
  }

  if (m.scanNotes) out.push('## Automated scan: hits confirmed or dismissed by the reviewer', '', m.scanNotes, '');
  if (m.mechRuleSummary?.length) {
    out.push(
      '## Automated scan: hits per rule (before review)',
      '',
      `Total mechanical hits: ${m.mechanicalTotal}.`,
      ''
    );
    out.push('| Rule | Count |', '|:-----|------:|');
    for (const r of m.mechRuleSummary) out.push(`| ${r.rule} | ${r.count} |`);
    out.push('');
  }
  if (m.note) out.push('## Residual risk: not checked, or needs follow-up', '', m.note, '');
  return out.join('\n') + '\n';
}

function renderMechSummary(m) {
  if (!m.mechRuleSummary?.length) return '';
  const rows = m.mechRuleSummary
    .map((r, i) => `<tr class="${i % 2 ? 'alt' : ''}"><td class="mono">${esc(r.rule)}</td><td>${r.count}</td></tr>`)
    .join('');
  return `<h2 class="section">Automated scan: hits per rule (before review)</h2>
  <p style="color:var(--muted);font-size:9pt">Total mechanical hits: ${m.mechanicalTotal}. LLM confirms/dismisses; PDF lists counts so the chat need not dump every hit.</p>
  <div class="table-wrap"><table class="rule-table">
    <thead><tr><th>Rule</th><th>Count</th></tr></thead>
    <tbody>${rows}</tbody>
  </table></div>`;
}

function svgDonut(sevCounts) {
  const colors = {
    Critical: '#b42318',
    High: '#c4320a',
    Medium: '#b54708',
    Low: '#175cd3'
  };
  const entries = Object.entries(sevCounts);
  const total = entries.reduce((a, [, n]) => a + n, 0) || 1;
  const cx = 90;
  const cy = 90;
  const r = 58;
  const stroke = 22;
  let angle = -Math.PI / 2;
  const arcs = [];
  for (const [name, n] of entries) {
    if (!n) continue;
    const sweep = (n / total) * Math.PI * 2;
    if (sweep >= Math.PI * 2 - 1e-6) {
      arcs.push(
        `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${colors[name]}" stroke-width="${stroke}"/>`
      );
      continue;
    }
    const x1 = cx + r * Math.cos(angle);
    const y1 = cy + r * Math.sin(angle);
    angle += sweep;
    const x2 = cx + r * Math.cos(angle);
    const y2 = cy + r * Math.sin(angle);
    const large = sweep > Math.PI ? 1 : 0;
    arcs.push(
      `<path d="M ${x1} ${y1} A ${r} ${r} 0 ${large} 1 ${x2} ${y2}" fill="none" stroke="${colors[name]}" stroke-width="${stroke}" stroke-linecap="butt"/>`
    );
  }
  const legend = entries
    .map(
      ([name, n]) =>
        `<div style="text-align:left;margin:2px 0"><span style="display:inline-block;width:10px;height:10px;background:${colors[name]};border-radius:2px;margin-right:6px"></span>${name}: ${n}</div>`
    )
    .join('');
  return `<div style="display:flex;align-items:center;gap:16px"><svg width="180" height="180" viewBox="0 0 180 180" role="img" aria-label="Severity donut">${arcs.join('')}<circle cx="${cx}" cy="${cy}" r="${r - stroke / 2 - 4}" fill="#fff"/><text x="${cx}" y="${cy + 4}" text-anchor="middle" font-size="16" font-weight="700" fill="#1a2332">${entries.reduce((a, [, n]) => a + n, 0)}</text></svg><div>${legend}</div></div>`;
}

function esc(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) continue;
    const key = a.slice(2);
    const next = argv[i + 1];
    if (!next || next.startsWith('--')) out[key] = true;
    else {
      out[key] = next;
      i++;
    }
  }
  return out;
}

function readJsonFile(p) {
  return fs.readFileSync(p, 'utf8').replace(/^\uFEFF/, '');
}

function fail(msg) {
  console.error(msg);
  process.exit(1);
}

main().catch((e) => {
  console.error(e?.stack || e);
  process.exit(1);
});

/**
 * One line per report in <root>/reports/review-history.jsonl (outside review-reports/, so the per-run clean-up keeps it).
 * scripts/review-trends.mjs reads these lines across repos. Skip with --no-history.
 */
function appendHistory(m, scan, outBase) {
  if (ARGS['no-history']) return;
  try {
    const { file, repo } = historyTarget(outBase);
    const rules = new Map();
    for (const f of m.primary || []) rules.set(f.rule, (rules.get(f.rule) || 0) + 1);
    const entry = {
      at: new Date().toISOString(),
      repo,
      tag: (() => {
        const d = path.dirname(outBase);
        return /^run-\d+$/i.test(path.basename(d)) ? path.basename(path.dirname(d)) : path.basename(d);
      })(),
      kind: m.kind || 'review',
      primaryKind: scan?.meta?.primaryKind || null,
      head: m.headCommit || null,
      score: m.score?.total ?? null,
      merge: m.mergeRecommendation || null,
      counts: m.sevCounts,
      topRules: [...rules.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 8)
        .map(([rule, n]) => ({ rule, n })),
      kitVersion: scan?.meta?.kitVersion || null
    };
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.appendFileSync(file, JSON.stringify(entry) + '\n', 'utf8');
  } catch (e) {
    console.error(`History not written: ${e.message}`);
  }
}
