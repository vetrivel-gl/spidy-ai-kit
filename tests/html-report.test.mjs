// HTML-only copy of a Playwright HTML report (dashboard/html-report.mjs, scripts/strip-html-report.mjs).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import {
  crc32,
  keepAttachment,
  readZip,
  reportInfo,
  stripHtmlReport,
  stripResult,
  writeZip
} from '../dashboard/html-report.mjs';
import { main } from '../scripts/strip-html-report.mjs';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'kit-html-report-'));

/** A small report shaped like Playwright's: index.html with the data zip in a <template>, data/ and trace/. */
function fakeReport(dir, { form = 'template', badPath = false } = {}) {
  const result = {
    retry: 0,
    status: 'failed',
    attachments: [
      { name: 'screenshot', contentType: 'image/png', path: 'data/aaa.png' },
      { name: 'stdout', contentType: 'text/plain', body: '[STEP 1] Open the list' },
      { name: 'video', contentType: 'video/webm', path: 'data/bbb.webm' },
      { name: 'error-context', contentType: 'text/markdown', path: badPath ? '../outside.md' : 'data/ccc.md' },
      { name: 'trace', contentType: 'application/zip', path: 'data/ddd.zip' },
      { name: 'api-TC-1', contentType: 'application/json', body: '{"status":1}' }
    ],
    steps: [
      { title: 'Open', attachments: [1], steps: [{ title: 'Screenshot', attachments: [0], steps: [] }] },
      { title: 'After Hooks', attachments: [2, 3, 4, 5], steps: [] }
    ]
  };
  const file = {
    fileId: 'f1',
    fileName: 'a.spec.ts',
    tests: [{ testId: 't1', title: 'TC-1 lists rows', results: [result] }]
  };
  const summary = {
    files: [
      {
        fileId: 'f1',
        tests: [
          {
            testId: 't1',
            results: [
              {
                attachments: result.attachments.map(({ name, contentType, path: p }) => ({
                  name,
                  contentType,
                  path: p
                }))
              }
            ]
          }
        ]
      }
    ],
    stats: { total: 1, unexpected: 1 },
    startTime: 1765500000000,
    duration: 61000
  };
  const zip = writeZip([
    { name: 'f1.json', data: Buffer.from(JSON.stringify(file)) },
    { name: 'report.json', data: Buffer.from(JSON.stringify(summary)) }
  ]).toString('base64');
  const data =
    form === 'template'
      ? `<template id="playwrightReportBase64">data:application/zip;base64,${zip}</template>`
      : `<script>window.playwrightReportBase64 = "data:application/zip;base64,${zip}";</script>`;
  fs.mkdirSync(path.join(dir, 'data'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'trace'), { recursive: true });
  fs.writeFileSync(
    path.join(dir, 'index.html'),
    `<!doctype html><html><body><div id=root></div>${data}<script>/*app*/</script></body></html>`
  );
  fs.writeFileSync(path.join(dir, 'data', 'aaa.png'), Buffer.alloc(5000, 1));
  fs.writeFileSync(path.join(dir, 'data', 'bbb.webm'), Buffer.alloc(8000, 2));
  fs.writeFileSync(path.join(dir, 'data', 'ccc.md'), '- button "Save"');
  fs.writeFileSync(path.join(dir, 'data', 'ddd.zip'), Buffer.alloc(20000, 3));
  fs.writeFileSync(path.join(dir, 'trace', 'index.html'), 'trace viewer');
  fs.writeFileSync(path.join(dir, 'favicon.svg'), '<svg/>');
  return dir;
}

/** The test data inside a report page, as { name: parsed JSON }. */
function dataOf(dir) {
  const html = fs.readFileSync(path.join(dir, 'index.html'), 'utf8');
  const m = html.match(/data:application\/zip;base64,([A-Za-z0-9+/=]+)/);
  return Object.fromEntries(
    readZip(Buffer.from(m[1], 'base64')).map((e) => [e.name, JSON.parse(e.data.toString('utf8'))])
  );
}

test('zip: CRC-32 check value, round trip, refuses what is not a zip', () => {
  assert.equal(crc32(Buffer.from('123456789')), 0xcbf43926);
  const entries = [
    { name: 'report.json', data: Buffer.from('{"a":1}') },
    { name: 'é/ü.txt', data: Buffer.from('ünïcode') },
    { name: 'empty', data: Buffer.alloc(0) },
    { name: 'big.bin', data: Buffer.alloc(300000, 7) }
  ];
  const back = readZip(writeZip(entries));
  assert.deepEqual(
    back.map((e) => e.name),
    entries.map((e) => e.name)
  );
  back.forEach((e, i) => assert.ok(e.data.equals(entries[i].data), e.name));
  assert.throws(() => readZip(Buffer.from('not a zip at all, not even close')), /not a zip/);
  const bad = writeZip([{ name: 'x', data: Buffer.from('hello') }]);
  const cd = bad.readUInt32LE(bad.length - 22 + 16);
  bad[cd + 16] ^= 0xff; // the entry's CRC in the central directory
  assert.throws(() => readZip(bad), /fails its check/);
});

test('a result keeps its text attachments; steps point at the renumbered ones', () => {
  assert.equal(keepAttachment({ contentType: 'text/plain' }), true);
  assert.equal(keepAttachment({ contentType: 'application/json' }), true);
  assert.equal(keepAttachment({ contentType: 'application/vnd.x+json' }), true);
  assert.equal(keepAttachment({ contentType: 'application/json; charset=utf-8' }), true, 'JSON with parameters');
  assert.equal(keepAttachment({ contentType: 'Text/Plain; charset=UTF-8' }), true);
  assert.equal(keepAttachment({ contentType: 'image/png' }), false);
  assert.equal(keepAttachment({ contentType: 'application/zip' }), false);
  assert.equal(keepAttachment({}), false);
  const r = {
    attachments: [
      { contentType: 'image/png' },
      { contentType: 'text/plain', name: 'stdout' },
      { contentType: 'application/zip' },
      { contentType: 'text/markdown', name: 'ctx' }
    ],
    steps: [{ attachments: [0, 1], steps: [{ attachments: [2, 3] }] }, { attachments: [0] }]
  };
  const dropped = stripResult(r);
  assert.equal(dropped.length, 2);
  assert.deepEqual(
    r.attachments.map((a) => a.name),
    ['stdout', 'ctx']
  );
  assert.deepEqual(r.steps[0].attachments, [0]);
  assert.deepEqual(r.steps[0].steps[0].attachments, [1]);
  assert.deepEqual(r.steps[1].attachments, []);
});

test('HTML-only copy: no screenshots, videos or traces; the rest of the report as it was', () => {
  for (const form of ['template', 'script']) {
    const src = fakeReport(tmp(), { form });
    const before = fs.readFileSync(path.join(src, 'index.html'), 'utf8');
    const dest = path.join(tmp(), 'light');
    const r = stripHtmlReport(src, dest);
    assert.equal(r.tests, 1);
    assert.equal(r.kept, 3, form);
    assert.deepEqual(r.dropped, { screenshots: 1, videos: 1, traces: 1, other: 0 });
    assert.ok(r.bytesAfter < r.bytesBefore / 10, `${r.bytesAfter} < ${r.bytesBefore}`);

    assert.deepEqual(fs.readdirSync(path.join(dest, 'data')), ['ccc.md'], 'only files kept attachments point at');
    assert.equal(fs.existsSync(path.join(dest, 'trace')), false, 'no trace viewer');
    assert.equal(fs.existsSync(path.join(dest, 'favicon.svg')), true, 'other top-level files come along');
    const html = fs.readFileSync(path.join(dest, 'index.html'), 'utf8');
    assert.ok(
      html.includes('<div id=root></div>') && html.includes('<script>/*app*/</script>'),
      'the page around the data is the same'
    );

    const d = dataOf(dest);
    const res = d['f1.json'].tests[0].results[0];
    assert.deepEqual(
      res.attachments.map((a) => a.name),
      ['stdout', 'error-context', 'api-TC-1']
    );
    assert.deepEqual(res.steps[0].attachments, [0]);
    assert.deepEqual(res.steps[0].steps[0].attachments, []);
    assert.deepEqual(res.steps[1].attachments, [1, 2]);
    assert.equal(res.status, 'failed');
    assert.deepEqual(
      d['report.json'].files[0].tests[0].results[0].attachments.map((a) => a.name),
      ['stdout', 'error-context', 'api-TC-1']
    );
    assert.deepEqual(d['report.json'].stats, { total: 1, unexpected: 1 });

    assert.equal(fs.readFileSync(path.join(src, 'index.html'), 'utf8'), before, 'the original is not changed');
    assert.equal(fs.readdirSync(path.join(src, 'data')).length, 4);
  }
});

test('HTML-only copy: refuses unsafe or unclear targets', () => {
  const src = fakeReport(tmp());
  assert.throws(() => stripHtmlReport(src, src), /outside the report folder/);
  assert.throws(() => stripHtmlReport(src, path.join(src, 'light')), /outside the report folder/);
  const dest = tmp();
  fs.writeFileSync(path.join(dest, 'keep.txt'), 'x');
  assert.throws(() => stripHtmlReport(src, dest), /not empty/);
  assert.equal(stripHtmlReport(src, dest, { force: true }).tests, 1);
  assert.equal(fs.existsSync(path.join(dest, 'keep.txt')), false);
  assert.throws(() => stripHtmlReport(tmp(), path.join(tmp(), 'x')), /no index\.html/);
  const plain = tmp();
  fs.writeFileSync(path.join(plain, 'index.html'), '<html>no data</html>');
  assert.throws(() => stripHtmlReport(plain, path.join(tmp(), 'x')), /no report data/);
  // A data/ file name with other characters (Playwright: hash + the original extension) is copied.
  const odd = fakeReport(tmp());
  fs.renameSync(path.join(odd, 'data', 'ccc.md'), path.join(odd, 'data', 'ccc+1 (copy).md'));
  const page = fs.readFileSync(path.join(odd, 'index.html'), 'utf8');
  const zipB64 = page.match(/base64,([A-Za-z0-9+/=]+)/)[1];
  const entries = readZip(Buffer.from(zipB64, 'base64')).map((e) =>
    e.name === 'f1.json'
      ? { name: e.name, data: Buffer.from(e.data.toString('utf8').replace('data/ccc.md', 'data/ccc+1 (copy).md')) }
      : e
  );
  fs.writeFileSync(path.join(odd, 'index.html'), page.replace(zipB64, writeZip(entries).toString('base64')));
  const oddOut = path.join(tmp(), 'odd');
  stripHtmlReport(odd, oddOut);
  assert.deepEqual(fs.readdirSync(path.join(oddOut, 'data')), ['ccc+1 (copy).md']);
  // An attachment path outside data/ is not read or copied, and does not stop the copy.
  const bad = fakeReport(tmp(), { badPath: true });
  fs.writeFileSync(path.join(bad, '..', 'outside.md'), 'secret');
  const out = path.join(tmp(), 'x');
  assert.equal(stripHtmlReport(bad, out).tests, 1);
  assert.equal(fs.readdirSync(path.join(out, 'data')).length, 0, 'nothing from outside the report');
  // A folder that holds the report is refused, with force too (it would be removed with the report).
  const outer = tmp();
  const inner = fakeReport(path.join(outer, 'playwright-report'));
  assert.throws(() => stripHtmlReport(inner, outer, { force: true }), /must not hold the report/);
  assert.equal(fs.existsSync(path.join(inner, 'index.html')), true, 'the report is still there');
});

test('inlined text: the copy is one page; reportInfo reads what the report is about', () => {
  const src = fakeReport(tmp());
  const dest = path.join(tmp(), 'one-page');
  const r = stripHtmlReport(src, dest, { inlineUpTo: 1024 });
  assert.equal(r.kept, 3);
  assert.deepEqual(fs.readdirSync(path.join(dest, 'data')), [], 'no file left next to the page');
  const ctx = dataOf(dest)['f1.json'].tests[0].results[0].attachments.find((a) => a.name === 'error-context');
  assert.deepEqual(ctx, { name: 'error-context', contentType: 'text/markdown', body: '- button "Save"' });
  // Bigger than the limit: stays a file.
  const dest2 = path.join(tmp(), 'limit');
  stripHtmlReport(src, dest2, { inlineUpTo: 5 });
  assert.deepEqual(fs.readdirSync(path.join(dest2, 'data')), ['ccc.md']);

  assert.deepEqual(reportInfo(src), {
    startTime: 1765500000000,
    duration: 61000,
    stats: { total: 1, expected: 0, unexpected: 1, flaky: 0, skipped: 0 },
    projects: []
  });
  assert.deepEqual(reportInfo(dest).stats, reportInfo(src).stats, 'the copy reports the same');
  assert.throws(() => reportInfo(tmp()), /no index\.html/);
});

test('strip-html-report command: summary, JSON, usage errors', () => {
  const src = fakeReport(tmp());
  const dest = path.join(tmp(), 'light');
  const out = [];
  const { write } = process.stdout;
  process.stdout.write = (s) => out.push(String(s)) && true;
  try {
    assert.equal(main([src, dest, '--json']), 0);
    assert.equal(main([src, dest]), 1, 'not empty without --force');
    assert.equal(main([src, dest, '--force']), 0);
  } finally {
    process.stdout.write = write;
  }
  assert.equal(JSON.parse(out[0]).dropped.traces, 1);
  assert.match(
    out.join(''),
    /HTML-only copy written: .*1 tests; left out 1 screenshot\(s\), 1 video\(s\), 1 trace\(s\); kept 3 text attachment\(s\)/s
  );
  const err = process.stderr.write;
  process.stderr.write = () => true;
  try {
    assert.equal(main([src]), 2);
    assert.equal(main([src, dest, '--nope']), 2);
  } finally {
    process.stderr.write = err;
  }
});
