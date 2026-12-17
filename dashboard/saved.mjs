// Saved results: answers you keep (a feedback point check, a run's result) so they are still there when you come
// back, until you remove them or clear the list. Stored in ~/.ai-kit/saved.json, never in a repo.

import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const MAX_ITEMS = 300;
const MAX_TEXT = 40_000;
const savedFile = (env) => path.join(env.AI_KIT_HOME || path.join(os.homedir(), '.ai-kit'), 'saved.json');
const clean = (v, max) =>
  String(v ?? '')
    // eslint-disable-next-line no-control-regex -- strips control characters on purpose
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, ' ')
    .slice(0, max);

export function listSaved(env = process.env) {
  try {
    const d = JSON.parse(fs.readFileSync(savedFile(env), 'utf8'));
    return Array.isArray(d.items) ? d.items : [];
  } catch {
    return [];
  }
}

function write(items, env) {
  const f = savedFile(env);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  const tmp = `${f}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify({ items }, null, 2)}\n`);
  fs.renameSync(tmp, f);
}

/** Keep one result. The same key (for example one feedback point) replaces the older answer. */
export function saveResult({ key, kind, title, target, text, meta } = {}, env = process.env) {
  const body = clean(text, MAX_TEXT).trim();
  if (!body) return { error: 'nothing to save yet: wait for the run to finish' };
  const item = {
    id: `sv${Date.now().toString(36)}${crypto.randomBytes(3).toString('hex')}`,
    key: clean(key, 200) || null,
    kind: clean(kind, 40) || 'result',
    title: clean(title, 200) || 'Saved result',
    target: clean(target, 300),
    text: body,
    meta: meta && typeof meta === 'object' && JSON.stringify(meta).length <= 2000 ? meta : undefined,
    at: new Date().toISOString()
  };
  const items = [item, ...listSaved(env).filter((x) => !item.key || x.key !== item.key)].slice(0, MAX_ITEMS);
  write(items, env);
  return { ok: true, item };
}

export function removeSaved(id, env = process.env) {
  const items = listSaved(env);
  const next = items.filter((x) => x.id !== id);
  if (next.length === items.length) return { error: 'not found' };
  write(next, env);
  return { ok: true };
}

/** Empty the list; the old file is kept as saved.json.bak. */
export function clearSaved(env = process.env) {
  const f = savedFile(env);
  if (fs.existsSync(f)) fs.copyFileSync(f, `${f}.bak`);
  write([], env);
  return { ok: true };
}
