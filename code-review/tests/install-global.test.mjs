import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const KIT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const listAll = (dir) =>
  fs.existsSync(dir) ? fs.readdirSync(dir, { recursive: true }).map((p) => p.split(path.sep).join('/')) : [];

test('install --global writes only into the moved user folder (AI_KIT_USER_HOME, CLAUDE_HOME, CURSOR_HOME)', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'crk-global-'));
  const realHome = path.join(tmp, 'real-home'); // stands in for the OS home: must stay empty
  const userHome = path.join(tmp, 'user');
  const claudeHome = path.join(tmp, 'claude-elsewhere');
  const cursorHome = path.join(tmp, 'cursor-elsewhere');
  const reports = path.join(tmp, 'reports');
  for (const d of [realHome, userHome]) fs.mkdirSync(d, { recursive: true });
  try {
    const r = spawnSync(
      process.execPath,
      [path.join(KIT, 'install.mjs'), '--global', '--tool', 'both', '--reports-dir', reports],
      {
        encoding: 'utf8',
        env: {
          ...process.env,
          HOME: realHome,
          USERPROFILE: realHome,
          XDG_CONFIG_HOME: path.join(realHome, '.config'),
          AI_KIT_USER_HOME: userHome,
          CLAUDE_HOME: claudeHome,
          CURSOR_HOME: cursorHome
        }
      }
    );
    assert.equal(r.status, 0, r.stderr || r.stdout);
    assert.deepEqual(listAll(realHome), [], 'nothing is written to the OS home');
    assert.ok(fs.existsSync(path.join(claudeHome, 'commands', 'pr-code-review.md')));
    assert.ok(fs.existsSync(path.join(claudeHome, 'agents', 'pr-reviewer.md')));
    assert.ok(fs.existsSync(path.join(cursorHome, 'skills', 'code-review', 'SKILL.md')));
    const cmd = fs.readFileSync(path.join(claudeHome, 'commands', 'pr-code-review.md'), 'utf8');
    assert.ok(!cmd.includes(`${realHome.split(path.sep).join('/')}/`), 'command paths do not point at the OS home');
    const config = JSON.parse(fs.readFileSync(path.join(userHome, '.code-review-kit.json'), 'utf8'));
    assert.equal(config.reportsDir, reports.split(path.sep).join('/'));
    assert.match(fs.readFileSync(path.join(userHome, '.config', 'git', 'ignore'), 'utf8'), /reports\/review-reports\//);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
