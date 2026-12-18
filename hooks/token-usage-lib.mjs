/**
 * Shared helpers for per-command token logging (Cursor hooks).
 * Logs live under .cursor/token-usage/ (gitignored except README).
 */
import fs from 'node:fs';
import path from 'node:path';

export const USAGE_DIR = '.cursor/token-usage';
export const CURRENT_FILE = path.join(USAGE_DIR, 'current.json');
export const LOG_FILE = path.join(USAGE_DIR, 'log.jsonl');
export const LAST_TURN_FILE = path.join(USAGE_DIR, 'last-turn.json');

/** Known kit slash commands — used to stamp the active command from the prompt. */
export const KNOWN_COMMANDS = [
  'qa',
  'check',
  'doctor',
  'ship',
  'setup',
  'generate-ui-tests',
  'generate-api-tests',
  'generate-regression',
  'update-context',
  'help',
  'kit-help',
  'verify-code',
  'pr-code-review',
  're-review',
  'review-report',
  'address-review',
  'verify-functional',
  'review-help'
];

export function ensureUsageDir(cwd = process.cwd()) {
  const dir = path.join(cwd, USAGE_DIR);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function readStdinJson() {
  const raw = fs.readFileSync(0, 'utf8').trim();
  if (!raw) return {};
  try {
    return JSON.parse(raw);
  } catch {
    return { _parse_error: true, _raw: raw.slice(0, 200) };
  }
}

export function writeStdoutJson(obj) {
  process.stdout.write(JSON.stringify(obj ?? {}));
}

/** Extract `/command-name` from the start or first line of a prompt. */
export function detectSlashCommand(prompt) {
  if (!prompt || typeof prompt !== 'string') return null;
  const text = prompt.trim();
  const known = KNOWN_COMMANDS.map((c) => c.replace(/-/g, '\\-')).join('|');
  const re = new RegExp(`(?:^|\\n)\\s*/(${known})(?![\\w-])`, 'i');
  const m = text.match(re);
  if (m) return `/${m[1].toLowerCase()}`;
  const any = text.match(/(?:^|\n)\s*\/([a-z][a-z0-9-]{1,40})(?![\w-])/i);
  return any ? `/${any[1].toLowerCase()}` : null;
}

export function readCurrent(cwd = process.cwd()) {
  const file = path.join(cwd, CURRENT_FILE);
  if (!fs.existsSync(file)) return null;
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

export function writeCurrent(data, cwd = process.cwd()) {
  ensureUsageDir(cwd);
  fs.writeFileSync(path.join(cwd, CURRENT_FILE), `${JSON.stringify(data, null, 2)}\n`, 'utf8');
}

export function appendLog(entry, cwd = process.cwd()) {
  ensureUsageDir(cwd);
  fs.appendFileSync(path.join(cwd, LOG_FILE), `${JSON.stringify(entry)}\n`, 'utf8');
}

export function writeLastTurn(entry, cwd = process.cwd()) {
  ensureUsageDir(cwd);
  fs.writeFileSync(path.join(cwd, LAST_TURN_FILE), `${JSON.stringify(entry, null, 2)}\n`, 'utf8');
}

export function readLastTurn(cwd = process.cwd()) {
  const file = path.join(cwd, LAST_TURN_FILE);
  if (!fs.existsSync(file)) return null;
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

/** Detect which host fired the hook (best-effort). */
export function detectHookHost(payload = {}) {
  const name = String(payload.hook_event_name || payload.hookEventName || '').toLowerCase();
  if (name === 'beforesubmitprompt' || payload.cursor_version || payload.composer_mode) {
    return 'cursor';
  }
  if (name.includes('userprompt') || name === 'stop' || name === 'subagentstop') {
    // Claude Code + VS Code Copilot share Claude-style event names
    if (payload.transcript_path || payload.cwd || payload.session_id) {
      return payload.claude_code_version || (payload.permission_mode !== null && payload.permission_mode !== undefined)
        ? 'claude'
        : 'copilot-or-claude';
    }
  }
  if (payload.prompt !== null && payload.prompt !== undefined && !payload.hook_event_name) return 'cursor';
  return 'unknown';
}

/**
 * Sum usage objects found in a Claude / VS Code transcript JSONL.
 * Prefer messages at/after `sinceIso` when provided (this turn).
 * Sub-agent turns count too: rows marked `isSidechain` in the main file, and the sub-agent transcripts
 * Claude Code keeps next to it (`<session>/subagents/*.jsonl`). They are added to the totals and also
 * reported as `subagent_*` so the main chat and the agents can be told apart. Each message counts once.
 */
/** Add the usage rows of one transcript; `seen` (Map: message id → its numbers so far) spans the sub-agent files too. */
function sumUsageRows(raw, sinceMs, seen, bucket, forceSide = false) {
  for (const line of raw.split(/\r?\n/)) {
    const t = line.trim();
    if (!t) continue;
    let row;
    try {
      row = JSON.parse(t);
    } catch {
      continue;
    }
    const ts = row.timestamp || row.ts || row.created_at || row.message?.timestamp || null;
    if (!Number.isNaN(sinceMs) && ts) {
      const ms = typeof ts === 'number' ? ts : Date.parse(ts);
      if (!Number.isNaN(ms) && ms < sinceMs - 2000) continue;
    }
    const usage =
      row.usage ||
      row.message?.usage ||
      row.message?.message?.usage ||
      row.tool_response?.usage ||
      row.data?.usage ||
      null;
    if (!usage || typeof usage !== 'object') continue;
    const i = usage.input_tokens ?? usage.inputTokens;
    const o = usage.output_tokens ?? usage.outputTokens;
    const cr = usage.cache_read_input_tokens ?? usage.cache_read_tokens ?? usage.cacheReadTokens ?? usage.cachedTokens;
    const cw = usage.cache_creation_input_tokens ?? usage.cache_write_tokens ?? usage.cacheWriteTokens;
    if (typeof i !== 'number' && typeof o !== 'number' && typeof cr !== 'number' && typeof cw !== 'number') continue;
    const side = forceSide || row.isSidechain === true;
    const target = side ? bucket.side : bucket.main;
    target.found = true;
    const now = {
      input: typeof i === 'number' ? i : 0,
      output: typeof o === 'number' ? o : 0,
      cacheRead: typeof cr === 'number' ? cr : 0,
      cacheWrite: typeof cw === 'number' ? cw : 0
    };
    // Claude Code writes one row per content block of a reply, all with the same message id, and the output count
    // grows while the reply streams: count each reply once, with its largest (final) numbers.
    const id = row.message?.id || row.requestId || row.uuid || null;
    const prev = id ? seen.get(id) : null;
    const add = prev ? Object.fromEntries(Object.keys(now).map((k) => [k, Math.max(0, now[k] - prev[k])])) : now;
    if (id) seen.set(id, prev ? Object.fromEntries(Object.keys(now).map((k) => [k, Math.max(now[k], prev[k])])) : now);
    target.input += add.input;
    target.output += add.output;
    target.cacheRead += add.cacheRead;
    target.cacheWrite += add.cacheWrite;
    const m = row.model || row.message?.model || row.message?.message?.model || row.data?.model || null;
    if (m && !side) bucket.model = m;
    if (side) bucket.sideFiles.add(forceSide ? 'file' : 'sidechain');
  }
}

/** Claude Code keeps sub-agent transcripts in `<session>/subagents/` next to `<session>.jsonl`. */
export function subagentTranscripts(transcriptPath) {
  const dir = path.join(transcriptPath.replace(/\.jsonl$/i, ''), 'subagents');
  try {
    return fs
      .readdirSync(dir)
      .filter((f) => f.endsWith('.jsonl'))
      .map((f) => path.join(dir, f));
  } catch {
    return [];
  }
}

export function extractTokensFromTranscript(transcriptPath, { sinceIso } = {}) {
  if (!transcriptPath || !fs.existsSync(transcriptPath)) return null;
  let raw;
  try {
    raw = fs.readFileSync(transcriptPath, 'utf8');
  } catch {
    return null;
  }
  const sinceMs = sinceIso ? Date.parse(sinceIso) : NaN;
  const blank = () => ({ found: false, input: 0, output: 0, cacheRead: 0, cacheWrite: 0 });
  const bucket = { main: blank(), side: blank(), model: null, sideFiles: new Set() };
  const seen = new Map();
  sumUsageRows(raw, sinceMs, seen, bucket);
  const files = subagentTranscripts(transcriptPath);
  for (const f of files) {
    try {
      sumUsageRows(fs.readFileSync(f, 'utf8'), sinceMs, seen, bucket, true);
    } catch {
      // skip unreadable sub-agent file
    }
  }
  const { main, side } = bucket;
  if (!main.found && !side.found) return null;
  const input = main.input + side.input;
  const output = main.output + side.output;
  const out = {
    input_tokens: input,
    output_tokens: output,
    cache_read_tokens: main.cacheRead + side.cacheRead,
    cache_write_tokens: main.cacheWrite + side.cacheWrite,
    total_tokens: input + output,
    model: bucket.model
  };
  if (side.found) {
    out.subagent_input_tokens = side.input;
    out.subagent_output_tokens = side.output;
    out.subagent_total_tokens = side.input + side.output;
  }
  return out;
}

/**
 * VS Code Copilot Agent Debug Log (main.jsonl).
 * Path is usually next to the chat transcript:
 *   .../GitHub.copilot-chat/transcripts/<sid>.jsonl
 *   .../GitHub.copilot-chat/debug-logs/<sid>/main.jsonl
 * Requires setting: github.copilot.chat.agentDebugLog.fileLogging.enabled = true
 * Note: many builds only write session_start here — prefer chatSessions for tokens.
 */
export function resolveCopilotDebugLogPath(transcriptPath) {
  if (!transcriptPath) return null;
  const norm = String(transcriptPath).replace(/\\/g, '/');
  const m = norm.match(/^(.*)\/transcripts\/([^/]+)\.jsonl$/i);
  if (!m) return null;
  const sid = m[2];
  const debugMain = path.join(m[1], 'debug-logs', sid, 'main.jsonl');
  return debugMain;
}

/**
 * VS Code Copilot chat session CRDT log (has promptTokens / completionTokens).
 *   .../workspaceStorage/<ws>/GitHub.copilot-chat/transcripts/<sid>.jsonl
 *   .../workspaceStorage/<ws>/chatSessions/<sid>.jsonl
 */
export function resolveCopilotChatSessionPath(transcriptPath) {
  if (!transcriptPath) return null;
  const norm = String(transcriptPath).replace(/\\/g, '/');
  const m = norm.match(/^(.*)\/workspaceStorage\/([^/]+)\/GitHub\.copilot-chat\/transcripts\/([^/]+)\.jsonl$/i);
  if (!m) return null;
  const root = m[1];
  const ws = m[2];
  const sid = m[3];
  return path.join(root, 'workspaceStorage', ws, 'chatSessions', `${sid}.jsonl`);
}

/**
 * Reconstruct per-request prompt/completion tokens from VS Code chatSessions JSONL.
 * Uses the latest request that has token fields (optionally filtered by sinceIso).
 */
export function extractTokensFromCopilotChatSession(sessionPath, { sinceIso } = {}) {
  if (!sessionPath || !fs.existsSync(sessionPath)) return null;
  let raw;
  try {
    raw = fs.readFileSync(sessionPath, 'utf8');
  } catch {
    return null;
  }

  /** @type {Map<number, { promptTokens?: number, completionTokens?: number, modelId?: string, timestamp?: number }>} */
  const reqs = new Map();

  const upsert = (idx, patch) => {
    if (typeof idx !== 'number' || Number.isNaN(idx)) return;
    if (!reqs.has(idx)) reqs.set(idx, {});
    Object.assign(reqs.get(idx), patch);
  };

  for (const line of raw.split(/\r?\n/)) {
    const t = line.trim();
    if (!t) continue;
    let row;
    try {
      row = JSON.parse(t);
    } catch {
      continue;
    }
    const { k } = row;
    if (!Array.isArray(k) || k[0] !== 'requests') continue;

    // kind 1: ["requests", N, "promptTokens"|"completionTokens"|...]
    if (row.kind === 1 && k.length === 3 && typeof k[1] === 'number') {
      const field = k[2];
      if (field === 'promptTokens' && typeof row.v === 'number') {
        upsert(k[1], { promptTokens: row.v });
      } else if (field === 'completionTokens' && typeof row.v === 'number') {
        upsert(k[1], { completionTokens: row.v });
      } else if (field === 'modelId' && row.v) {
        upsert(k[1], { modelId: String(row.v) });
      } else if (field === 'timestamp' && typeof row.v === 'number') {
        upsert(k[1], { timestamp: row.v });
      }
      continue;
    }

    // kind 2: full requests array replace
    if (row.kind === 2 && k.length === 1 && Array.isArray(row.v)) {
      row.v.forEach((req, idx) => {
        if (!req || typeof req !== 'object' || !req.requestId) return;
        const patch = {};
        if (typeof req.promptTokens === 'number') patch.promptTokens = req.promptTokens;
        if (typeof req.completionTokens === 'number') patch.completionTokens = req.completionTokens;
        if (req.modelId) patch.modelId = String(req.modelId);
        if (typeof req.timestamp === 'number') patch.timestamp = req.timestamp;
        upsert(idx, patch);
      });
      continue;
    }

    // kind 2: single request replace ["requests", N]
    if (row.kind === 2 && k.length === 2 && typeof k[1] === 'number' && row.v?.requestId) {
      const req = row.v;
      const patch = {};
      if (typeof req.promptTokens === 'number') patch.promptTokens = req.promptTokens;
      if (typeof req.completionTokens === 'number') patch.completionTokens = req.completionTokens;
      if (req.modelId) patch.modelId = String(req.modelId);
      if (typeof req.timestamp === 'number') patch.timestamp = req.timestamp;
      upsert(k[1], patch);
    }
  }

  const withTokens = [...reqs.entries()]
    .filter(([, r]) => typeof r.promptTokens === 'number' || typeof r.completionTokens === 'number')
    .sort((a, b) => a[0] - b[0]);
  if (!withTokens.length) return null;

  const sinceMs = sinceIso ? Date.parse(sinceIso) : NaN;
  let chosen = null;
  if (!Number.isNaN(sinceMs)) {
    // Prefer last request at/after command stamp (15s skew — hook vs request clock)
    const recent = withTokens.filter(([, r]) => {
      if (typeof r.timestamp !== 'number') return false;
      return r.timestamp >= sinceMs - 15000;
    });
    if (recent.length) chosen = recent[recent.length - 1][1];
  }
  // Fallback: highest request index with tokens (= latest turn in session)
  if (!chosen) chosen = withTokens[withTokens.length - 1][1];

  const input = typeof chosen.promptTokens === 'number' ? chosen.promptTokens : 0;
  const output = typeof chosen.completionTokens === 'number' ? chosen.completionTokens : 0;
  let model = chosen.modelId || null;
  if (model === 'copilot/auto') model = null; // not useful for Benchmark Model row

  return {
    input_tokens: input,
    output_tokens: output,
    cache_read_tokens: 0,
    cache_write_tokens: 0,
    total_tokens: input + output,
    model,
    request_count: withTokens.length
  };
}

export function extractTokensFromCopilotDebugLog(debugLogPath, { sinceIso } = {}) {
  if (!debugLogPath || !fs.existsSync(debugLogPath)) return null;
  let raw;
  try {
    raw = fs.readFileSync(debugLogPath, 'utf8');
  } catch {
    return null;
  }
  const sinceMs = sinceIso ? Date.parse(sinceIso) : NaN;
  let input = 0;
  let output = 0;
  let cacheRead = 0;
  let found = false;
  let model = null;
  let llmRequests = 0;

  for (const line of raw.split(/\r?\n/)) {
    const t = line.trim();
    if (!t) continue;
    let row;
    try {
      row = JSON.parse(t);
    } catch {
      continue;
    }
    const typ = String(row.type || row.name || '').toLowerCase();
    if (!typ.includes('llm') && !typ.includes('request')) {
      // still allow attrs with inputTokens on other event types
      if (!row.attrs?.inputTokens && (row.attrs?.input_tokens === null || row.attrs?.input_tokens === undefined)) {
        continue;
      }
    }
    const ts = row.ts ?? row.timestamp ?? null;
    if (!Number.isNaN(sinceMs) && ts !== null && ts !== undefined) {
      const ms = typeof ts === 'number' ? (ts < 1e12 ? ts * 1000 : ts) : Date.parse(ts);
      if (!Number.isNaN(ms) && ms < sinceMs - 2000) continue;
    }
    const attrs = row.attrs || row;
    const i = attrs.inputTokens ?? attrs.input_tokens;
    const o = attrs.outputTokens ?? attrs.output_tokens;
    const cr = attrs.cachedTokens ?? attrs.cache_read_tokens ?? attrs.cacheReadTokens;
    if (typeof i !== 'number' && typeof o !== 'number') continue;
    found = true;
    llmRequests += 1;
    if (typeof i === 'number') input += i;
    if (typeof o === 'number') output += o;
    if (typeof cr === 'number') cacheRead += cr;
    if (attrs.model || row.name) model = attrs.model || String(row.name).replace(/^chat:/, '');
  }

  if (!found) return null;
  return {
    input_tokens: input,
    output_tokens: output,
    cache_read_tokens: cacheRead,
    cache_write_tokens: 0,
    total_tokens: input + output,
    model,
    llm_requests: llmRequests
  };
}

/** True when transcript path looks like VS Code Copilot Chat. */
export function isCopilotTranscriptPath(transcriptPath) {
  return /GitHub\.copilot-chat/i.test(String(transcriptPath || ''));
}

/**
 * Read VS Code user settings for Copilot Agent Debug file logging.
 * Returns { enabled: boolean|null, settingsPath, settingKey }.
 * enabled=null means settings file missing / unreadable.
 */
export function readCopilotDebugFileLoggingSetting() {
  const settingKey = 'github.copilot.chat.agentDebugLog.fileLogging.enabled';
  const candidates = [];
  if (process.env.APPDATA) {
    candidates.push(path.join(process.env.APPDATA, 'Code', 'User', 'settings.json'));
    candidates.push(path.join(process.env.APPDATA, 'Code - Insiders', 'User', 'settings.json'));
  }
  if (process.env.HOME) {
    candidates.push(path.join(process.env.HOME, 'Library', 'Application Support', 'Code', 'User', 'settings.json'));
    candidates.push(path.join(process.env.HOME, '.config', 'Code', 'User', 'settings.json'));
  }
  for (const settingsPath of candidates) {
    if (!fs.existsSync(settingsPath)) continue;
    try {
      const raw = fs.readFileSync(settingsPath, 'utf8');
      // VS Code settings may be JSONC (comments) — strip // and /* */ lightly
      const json = raw.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
      const data = JSON.parse(json);
      if (Object.prototype.hasOwnProperty.call(data, settingKey)) {
        return { enabled: Boolean(data[settingKey]), settingsPath, settingKey };
      }
      // Key absent → unknown (do not treat as false; Cursor shares this machine)
      return { enabled: null, settingsPath, settingKey };
    } catch {
      return { enabled: null, settingsPath, settingKey };
    }
  }
  return { enabled: null, settingsPath: null, settingKey };
}

/** Message shown when Copilot token metering needs file logging. */
export function formatCopilotDebugEnableHint({ includeJson = true } = {}) {
  const lines = [
    '## Token metering — Copilot debug logging is OFF',
    '',
    'Copilot chat transcripts do **not** include token counts. Enable Agent Debug **file** logging, then start a **new** chat and re-run the command:',
    ''
  ];
  if (includeJson) {
    lines.push('```json', '{', '  "github.copilot.chat.agentDebugLog.fileLogging.enabled": true', '}', '```', '');
  } else {
    lines.push('`github.copilot.chat.agentDebugLog.fileLogging.enabled`: **true**', '');
  }
  lines.push(
    'VS Code: **Settings** → search `agentDebugLog fileLogging` → enable.',
    'Then: **Developer: Reload Window** → **new chat** → `/command` → summarize `--latest`.'
  );
  return lines.join('\n');
}

/** Pick token fields from whatever Cursor put on the hook payload. */
export function extractTokens(payload) {
  if (!payload || typeof payload !== 'object') return null;
  const nested = payload.token_usage || payload.tokenUsage || payload.usage || {};
  const pick = (...keys) => {
    for (const k of keys) {
      const v = payload[k] ?? nested[k];
      if (typeof v === 'number' && Number.isFinite(v)) return v;
    }
    return undefined;
  };
  const input = pick('input_tokens', 'inputTokens');
  const output = pick('output_tokens', 'outputTokens');
  const cacheRead = pick('cache_read_tokens', 'cacheReadTokens');
  const cacheWrite = pick('cache_write_tokens', 'cacheWriteTokens');
  const reasoning = pick('reasoning_tokens', 'reasoningTokens');
  const totalReported = pick('total_tokens', 'totalTokens');
  if (
    (input === null || input === undefined) &&
    (output === null || output === undefined) &&
    (cacheRead === null || cacheRead === undefined) &&
    (cacheWrite === null || cacheWrite === undefined) &&
    (totalReported === null || totalReported === undefined)
  ) {
    return null;
  }
  // Benchmark "this command" = input + output only (never add cache_read — that
  // double-counts context already in input). CONFIRMED, not assumed: Cursor's own
  // "input_tokens" is inclusive of cache_read_tokens/cache_write_tokens (per Cursor
  // community forum + independent third-party reverse-engineering of the stop-hook
  // payload) — unlike Anthropic's raw API, which reports only the post-cache-breakpoint
  // tail. Ignore host total_tokens if it looks like input+output+cache (larger than
  // input+output).
  const io = [input, output].filter((n) => typeof n === 'number').reduce((a, b) => a + b, 0);
  let commandTokens = io;
  if (typeof totalReported === 'number' && totalReported > 0) {
    // Use host total only when it is not clearly input+cache inflated
    if (totalReported <= io + (output ?? 0) || totalReported <= io * 1.05) {
      commandTokens = totalReported;
    } else if (io > 0) {
      commandTokens = io;
    } else {
      commandTokens = totalReported;
    }
  }
  return {
    input_tokens: input ?? 0,
    output_tokens: output ?? 0,
    cache_read_tokens: cacheRead ?? 0,
    cache_write_tokens: cacheWrite ?? 0,
    reasoning_tokens: reasoning,
    total_tokens: commandTokens
  };
}

export function readLogLines(cwd = process.cwd()) {
  const file = path.join(cwd, LOG_FILE);
  if (!fs.existsSync(file)) return [];
  return fs
    .readFileSync(file, 'utf8')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => {
      try {
        return JSON.parse(l);
      } catch {
        return null;
      }
    })
    .filter(Boolean);
}

export function summarizeLog(entries, { command, since } = {}) {
  let rows = entries;
  if (command) {
    const needle = command.startsWith('/') ? command : `/${command}`;
    rows = rows.filter((e) => e.command === needle);
  }
  if (since) {
    const t = Date.parse(since);
    if (!Number.isNaN(t)) rows = rows.filter((e) => Date.parse(e.ts) >= t);
  }
  const byCommand = new Map();
  for (const e of rows) {
    const key = e.command || '(unstamped)';
    const agg = byCommand.get(key) || {
      command: key,
      turns: 0,
      input_tokens: 0,
      output_tokens: 0,
      cache_read_tokens: 0,
      cache_write_tokens: 0,
      total_tokens: 0,
      models: new Set()
    };
    agg.turns += 1;
    agg.input_tokens += e.input_tokens || 0;
    agg.output_tokens += e.output_tokens || 0;
    agg.cache_read_tokens += e.cache_read_tokens || 0;
    agg.cache_write_tokens += e.cache_write_tokens || 0;
    agg.total_tokens += e.total_tokens || 0;
    if (e.model) agg.models.add(e.model);
    byCommand.set(key, agg);
  }
  return [...byCommand.values()].map((a) => ({
    ...a,
    models: [...a.models].join(', ') || '—'
  }));
}
