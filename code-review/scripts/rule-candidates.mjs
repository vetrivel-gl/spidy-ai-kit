#!/usr/bin/env node
/**
 * Rule candidates: lessons from valid review comments (CodeAnt, Copilot, CodeRabbit, people, the kit's own open review)
 * that no kit rule covers yet. Collected automatically; turned into real rules only by /update-rules after a "yes".
 *
 *   node scripts/rule-candidates.mjs add [--source codeant] [--pr 24] [--repo <git-root>]  < candidates.json
 *        JSON: one object, an array, or { "candidates": [...] }. Fields: title, problem (required), fix, badCode, goodCode,
 *        file, url, key, scope (generic | project), type (scan-rule | lens-row | overlay-row), lens, stack.
 *   node scripts/rule-candidates.mjs list [--status pending|added|rejected|all] [--json]
 *   node scripts/rule-candidates.mjs decide --id RC-ab12cd34[,RC-…] --status added|rejected [--rule <new-rule-id>] [--note "…"]
 *   node scripts/rule-candidates.mjs where        # kit folder + candidates file
 *
 * File: <central reports folder>/rule-candidates.jsonl (outside every repo), or reports/review-reports/rule-candidates.jsonl
 * in the repo when no central folder is set. Same lesson seen again → its count goes up (one entry per lesson).
 * A rejected candidate is never proposed again; an added one is skipped.
 */

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { centralReportsDir, findGitRoot } from './report-paths.mjs';
import { redactSnippet } from './code-review-redact.mjs';

const KIT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export function candidatesFile({ repo } = {}) {
  const central = centralReportsDir();
  if (central) return path.join(central, 'rule-candidates.jsonl');
  return path.join(repo || findGitRoot() || process.cwd(), 'reports', 'review-reports', 'rule-candidates.jsonl');
}

export function readCandidates(file) {
  let text = '';
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch {
    return [];
  }
  const out = [];
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue;
    try {
      out.push(JSON.parse(line));
    } catch {
      /* skip a broken line */
    }
  }
  return out;
}

function writeCandidates(file, list) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, list.map((c) => JSON.stringify(c)).join('\n') + (list.length ? '\n' : ''), 'utf8');
}

const STOP = new Set([
  'a',
  'an',
  'the',
  'is',
  'are',
  'of',
  'to',
  'in',
  'on',
  'for',
  'and',
  'or',
  'with',
  'without',
  'not',
  'no',
  'be',
  'it',
  'this',
  'that',
  'should',
  'must',
  'use',
  'when'
]);
/** Same lesson → same key: explicit key, else the first meaningful words of the title. */
export function candidateKey(c) {
  if (c.key) return String(c.key).toLowerCase().trim();
  const words = String(c.title || c.problem || '')
    .toLowerCase()
    .replace(/[`'"().,:;!?[\]{}]/g, ' ')
    .split(/\s+/)
    .filter((w) => w && !STOP.has(w));
  return words.slice(0, 8).join(' ');
}

const clip = (v, n) => (v ? redactSnippet(String(v)).slice(0, n) : '');

/**
 * Add candidates; merges the same lesson. Returns counts.
 * @returns {{ added: number, merged: number, skipped: number, file: string }}
 */
export function addCandidates(items, { source = 'review', repo = '', pr = '', file = candidatesFile({ repo }) } = {}) {
  const list = readCandidates(file);
  const byKey = new Map(list.map((c) => [c.key, c]));
  const now = new Date().toISOString();
  let added = 0;
  let merged = 0;
  let skipped = 0;
  for (const raw of items) {
    const it = typeof raw === 'string' ? { title: raw, problem: raw } : raw || {};
    if (!it.title && !it.problem) {
      skipped++;
      continue;
    }
    const key = candidateKey(it);
    if (!key) {
      skipped++;
      continue;
    }
    const seen = {
      at: now,
      source: it.source || source,
      repo: path.basename(String(it.repo || repo || '')) || null,
      pr: it.pr || pr || null,
      file: it.file || null,
      url: it.url || null
    };
    const cur = byKey.get(key);
    if (cur) {
      cur.count = (cur.count || 1) + 1;
      cur.seen = [...(cur.seen || []), seen].slice(-20);
      cur.sources = [...new Set([...(cur.sources || []), seen.source])];
      cur.updatedAt = now;
      for (const f of ['fix', 'badCode', 'goodCode', 'lens', 'stack', 'scope', 'type']) {
        if (!cur[f] && it[f]) cur[f] = f.endsWith('Code') ? clip(it[f], 600) : String(it[f]);
      }
      merged++;
      continue;
    }
    const c = {
      id: `RC-${crypto.createHash('sha1').update(key).digest('hex').slice(0, 8)}`,
      key,
      status: 'pending',
      title: clip(it.title || it.problem, 160),
      problem: clip(it.problem || it.title, 800),
      fix: clip(it.fix || it.recommendation, 600),
      badCode: clip(it.badCode || it.currentCode, 600),
      goodCode: clip(it.goodCode || it.suggestedChange, 600),
      scope: ['generic', 'project'].includes(it.scope) ? it.scope : 'unknown',
      type: ['scan-rule', 'lens-row', 'overlay-row'].includes(it.type) ? it.type : 'unknown',
      lens: it.lens || null,
      stack: it.stack || null,
      sources: [seen.source],
      seen: [seen],
      count: 1,
      createdAt: now,
      updatedAt: now
    };
    list.push(c);
    byKey.set(key, c);
    added++;
  }
  if (added || merged) writeCandidates(file, list);
  return { added, merged, skipped, file };
}

export function decideCandidates(ids, status, { rule = '', note = '', file = candidatesFile() } = {}) {
  const list = readCandidates(file);
  const want = new Set(ids);
  let changed = 0;
  for (const c of list) {
    if (!want.has(c.id)) continue;
    c.status = status;
    c.decidedAt = new Date().toISOString();
    if (rule) c.rule = rule;
    if (note) c.note = note;
    changed++;
  }
  if (changed) writeCandidates(file, list);
  return changed;
}

// --- CLI ----------------------------------------------------------------------------------------------------
const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const [cmd = 'list', ...rest] = process.argv.slice(2);
  const ARGS = {};
  for (let i = 0; i < rest.length; i++) {
    if (!rest[i].startsWith('--')) continue;
    const n = rest[i + 1];
    ARGS[rest[i].slice(2)] = n !== undefined && !n.startsWith('--') ? (i++, n) : true;
  }
  const str = (v) => (v && v !== true ? String(v) : '');
  const repo = str(ARGS.repo) || findGitRoot() || '';
  const file = str(ARGS.file) || candidatesFile({ repo });
  const fail = (m) => {
    console.error(`rule-candidates: ${m}`);
    process.exit(1);
  };

  if (cmd === 'where') {
    console.log(`kit: ${KIT_ROOT.replace(/\\/g, '/')}`);
    console.log(`candidates: ${file.replace(/\\/g, '/')}`);
  } else if (cmd === 'add') {
    let text = '';
    try {
      text = fs.readFileSync(0, 'utf8');
    } catch {
      fail('pass the candidates as JSON on stdin');
    }
    let data;
    try {
      data = JSON.parse(text);
    } catch (e) {
      fail(`input is not valid JSON: ${e.message}`);
    }
    const items = Array.isArray(data) ? data : Array.isArray(data?.candidates) ? data.candidates : [data];
    const r = addCandidates(items, { source: str(ARGS.source) || 'review', repo, pr: str(ARGS.pr), file });
    console.log(
      `${r.added} new rule candidate(s), ${r.merged} seen again${r.skipped ? `, ${r.skipped} skipped` : ''} → ${r.file.replace(/\\/g, '/')}`
    );
    if (r.added || r.merged) console.log('Review them with /update-rules (nothing becomes a rule without your yes).');
  } else if (cmd === 'list') {
    const status = str(ARGS.status) || 'pending';
    const list = readCandidates(file)
      .filter((c) => status === 'all' || c.status === status)
      .sort((a, b) => (b.count || 1) - (a.count || 1) || String(a.createdAt).localeCompare(String(b.createdAt)));
    if (ARGS.json) {
      console.log(JSON.stringify({ file, kit: KIT_ROOT, candidates: list }, null, 2));
    } else if (!list.length) {
      console.log(`No ${status} rule candidates (${file.replace(/\\/g, '/')}).`);
    } else {
      console.log('| Id | Seen | From | Scope | Type | Title |\n|----|------|------|-------|------|-------|');
      for (const c of list) {
        console.log(
          `| ${c.id} | ${c.count || 1} | ${(c.sources || []).join(', ')} | ${c.scope} | ${c.type} | ${String(c.title).replace(/\|/g, '\\|')} |`
        );
      }
    }
  } else if (cmd === 'decide') {
    const ids = str(ARGS.id)
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const status = str(ARGS.status);
    if (!ids.length || !['added', 'rejected', 'pending'].includes(status)) {
      fail('pass --id RC-… --status added|rejected');
    }
    const n = decideCandidates(ids, status, { rule: str(ARGS.rule), note: str(ARGS.note), file });
    console.log(`${n} candidate(s) marked ${status}.`);
  } else {
    fail(`unknown command "${cmd}" (add | list | decide | where)`);
  }
}
