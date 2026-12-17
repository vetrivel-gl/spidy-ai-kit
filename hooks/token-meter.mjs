#!/usr/bin/env node
/**
 * Token meter (Claude Code). Measures only: it never blocks or changes a prompt or a tool call.
 *
 *   --event prompt   (UserPromptSubmit) remember when this turn started and which slash command it is
 *   --event stop     (Stop)             add up the tokens of this turn from the transcript (sub-agents included)
 *                                       and append one line to ~/.ai-kit/token-usage/log.jsonl
 *   --report [--days 30] [--json]      tokens per command: runs, average, largest, sub-agent share
 *
 * "Processed" tokens = input + cache read + cache write + output: what the model read and wrote this turn.
 * Prompt text is never stored; only the command name. Log: AI_KIT_TOKEN_LOG overrides the path.
 * Any error is swallowed (exit 0, no output): measuring must never get in the way.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { detectSlashCommand, extractTokensFromTranscript } from './token-usage-lib.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));

export function meterPaths(env = process.env) {
  const home = env.AI_KIT_HOME || path.resolve(HERE, '..');
  const dir = path.join(home, 'token-usage');
  return { dir, log: env.AI_KIT_TOKEN_LOG || path.join(dir, 'log.jsonl'), state: path.join(dir, 'sessions') };
}

const safeId = (s) =>
  String(s || 'unknown')
    .replace(/[^A-Za-z0-9_-]/g, '')
    .slice(0, 80) || 'unknown';

function readJson(f) {
  try {
    return JSON.parse(fs.readFileSync(f, 'utf8'));
  } catch {
    return null;
  }
}

/** UserPromptSubmit: stamp the turn. A prompt without a slash command is a follow-up of the last command. */
export function onPrompt(payload, env = process.env, now = new Date()) {
  const p = meterPaths(env);
  fs.mkdirSync(p.state, { recursive: true });
  const file = path.join(p.state, `${safeId(payload.session_id)}.json`);
  const prev = readJson(file) || {};
  const cmd = detectSlashCommand(payload.prompt || '');
  const state = {
    started: now.toISOString(),
    command: cmd || null,
    followUpOf: cmd ? null : prev.command || prev.followUpOf || null,
    transcript: payload.transcript_path || prev.transcript || null,
    cwd: payload.cwd || null
  };
  fs.writeFileSync(file, JSON.stringify(state));
  return state;
}

/** Stop: sum this turn's usage and append one log line. */
export function onStop(payload, env = process.env, now = new Date()) {
  const p = meterPaths(env);
  const state = readJson(path.join(p.state, `${safeId(payload.session_id)}.json`)) || {};
  const transcript = payload.transcript_path || state.transcript;
  const t = extractTokensFromTranscript(transcript, { sinceIso: state.started || undefined });
  if (!t) return null;
  const processed =
    (t.input_tokens || 0) + (t.cache_read_tokens || 0) + (t.cache_write_tokens || 0) + (t.output_tokens || 0);
  const entry = {
    time: now.toISOString(),
    session: safeId(payload.session_id),
    command: state.command || null,
    followUpOf: state.followUpOf || null,
    repo: path.basename(String(payload.cwd || state.cwd || '')) || null,
    model: t.model || null,
    seconds: state.started ? Math.round((now - new Date(state.started)) / 1000) : null,
    input: t.input_tokens || 0,
    cacheRead: t.cache_read_tokens || 0,
    cacheWrite: t.cache_write_tokens || 0,
    output: t.output_tokens || 0,
    processed,
    subagent: t.subagent_total_tokens ?? 0
  };
  fs.mkdirSync(path.dirname(p.log), { recursive: true });
  fs.appendFileSync(p.log, `${JSON.stringify(entry)}\n`);
  return entry;
}

/** Group log lines by command (a follow-up turn counts towards its command). */
export function summarize(lines, { days = 30, now = new Date() } = {}) {
  const since = now.getTime() - days * 86_400_000;
  const groups = new Map();
  for (const e of lines) {
    if (!e || Date.parse(e.time) < since) continue;
    const key = e.command || e.followUpOf || '(no command)';
    if (!groups.has(key)) {
      groups.set(key, {
        command: key,
        turns: 0,
        runs: 0,
        processed: 0,
        cacheRead: 0,
        fresh: 0,
        output: 0,
        subagent: 0,
        max: 0
      });
    }
    const g = groups.get(key);
    g.turns += 1;
    if (e.command) g.runs += 1;
    g.processed += e.processed || 0;
    g.cacheRead += e.cacheRead || 0;
    g.fresh += (e.input || 0) + (e.cacheWrite || 0);
    g.output += e.output || 0;
    g.subagent += e.subagent || 0;
    g.max = Math.max(g.max, e.processed || 0);
  }
  return [...groups.values()]
    .map((g) => ({ ...g, perRun: Math.round(g.processed / Math.max(g.runs, 1)) }))
    .sort((a, b) => b.processed - a.processed);
}

const k = (n) =>
  n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1)}M` : n >= 1000 ? `${Math.round(n / 1000)}k` : String(n);

export function reportMarkdown(rows, days) {
  if (!rows.length) {
    return `No measured turns in the last ${days} days. The meter logs after each reply once the hook is installed (node install.mjs).`;
  }
  const out = [
    `Tokens per command, last ${days} days. Follow-up turns count to their command.`,
    'Processed = cache read + new input + output. Cache reads (re-reading the conversation) cost far less than new input; new input and output are what a shorter review saves.',
    '',
    '| Command | Runs | Turns | Processed | Per run | Largest turn | Cache read | New input | Output | Sub-agent in+out |',
    '|:--------|-----:|------:|----------:|--------:|-------------:|-----------:|----------:|-------:|-----------------:|'
  ];
  for (const r of rows) {
    out.push(
      `| ${r.command} | ${r.runs} | ${r.turns} | ${k(r.processed)} | ${k(r.perRun)} | ${k(r.max)} | ${k(r.cacheRead)} | ${k(r.fresh)} | ${k(r.output)} | ${k(r.subagent)} |`
    );
  }
  return out.join('\n');
}

function readLog(file) {
  try {
    return fs
      .readFileSync(file, 'utf8')
      .split(/\r?\n/)
      .filter(Boolean)
      .map((l) => {
        try {
          return JSON.parse(l);
        } catch {
          return null;
        }
      });
  } catch {
    return [];
  }
}

function readStdin() {
  try {
    const raw = fs.readFileSync(0, 'utf8').trim();
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function main() {
  const argv = process.argv.slice(2);
  const opt = (name, dflt) => (argv.includes(name) ? argv[argv.indexOf(name) + 1] : dflt);
  if (argv.includes('--report')) {
    const days = Number(opt('--days', 30)) || 30;
    const rows = summarize(readLog(meterPaths().log), { days });
    console.log(argv.includes('--json') ? JSON.stringify({ days, rows }, null, 2) : reportMarkdown(rows, days));
    return;
  }
  const event = opt('--event', '');
  try {
    const payload = readStdin();
    if (event === 'prompt') onPrompt(payload);
    else if (event === 'stop') onStop(payload);
  } catch {
    /* never get in the way */
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
