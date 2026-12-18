#!/usr/bin/env node
/**
 * Convert a markdown file to PDF next to it (same basename .pdf).
 *
 * Usage:
 *   node <ai-kit>/scripts/md-to-pdf.mjs docs/architecture/ATS-123-sdr.md
 *
 * Uses npx md-to-pdf (downloaded on demand). Exit 0 on success.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const input = process.argv[2];
if (!input || input === '--help' || input === '-h') {
  console.log('Usage: node <ai-kit>/scripts/md-to-pdf.mjs <file.md>');
  process.exit(input ? 0 : 1);
}

const abs = path.resolve(process.cwd(), input);
if (!fs.existsSync(abs) || !abs.toLowerCase().endsWith('.md')) {
  console.error(`Not found or not .md: ${abs}`);
  process.exit(1);
}

const outPdf = abs.replace(/\.md$/i, '.pdf');
const r = spawnSync('npx', ['--yes', 'md-to-pdf', abs, '--dest', path.dirname(abs)], {
  cwd: process.cwd(),
  encoding: 'utf8',
  shell: process.platform === 'win32',
  timeout: 180_000,
  maxBuffer: 4 * 1024 * 1024,
  env: process.env
});

const out = `${r.stdout || ''}${r.stderr || ''}`.trim();
if (out) console.log(out);

if (r.status !== 0) {
  console.error('md-to-pdf failed. Markdown was saved; print to PDF manually if needed.');
  process.exit(r.status ?? 1);
}

if (fs.existsSync(outPdf)) {
  console.log(`Wrote ${path.relative(process.cwd(), outPdf).replace(/\\/g, '/')}`);
  process.exit(0);
}

// md-to-pdf may write beside source with default name
const alt = abs.replace(/\.md$/i, '.pdf');
if (fs.existsSync(alt)) {
  console.log(`Wrote ${path.relative(process.cwd(), alt).replace(/\\/g, '/')}`);
  process.exit(0);
}

console.error('md-to-pdf exited 0 but PDF not found next to the .md');
process.exit(1);
