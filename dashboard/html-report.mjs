/**
 * HTML-only copy of a Playwright HTML report: the same report page, without screenshots, videos and traces.
 *
 * A Playwright HTML report is `index.html` (its test data is a base64 zip inside the page), a `data/` folder with the
 * attachments and a `trace/` folder with the trace viewer. Most of its size is traces and screenshots (about 8 MB per
 * failed test). The copy keeps every test, result, error, step and text attachment (stdout, error context, JSON),
 * and drops the rest: their entries are taken out of the test data (steps point to attachments by position, so those
 * are renumbered), so the page shows no empty screenshot or trace sections. The original report is not changed.
 *
 * No dependencies: the zip inside the page is read and written here (deflate from node:zlib).
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

// ---------------------------------------------------------------------------------------------------------------
// Zip (the subset Playwright's report uses: stored or deflated entries, no zip64, no encryption)

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

export function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** Entries of a zip: [{ name, data }]. Throws on anything outside the subset above. */
export function readZip(buf) {
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 0xffff); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error('not a zip (no end of central directory)');
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const out = [];
  for (let n = 0; n < count; n++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error('zip central directory is damaged');
    const flags = buf.readUInt16LE(p + 8);
    const method = buf.readUInt16LE(p + 10);
    const csize = buf.readUInt32LE(p + 20);
    const usize = buf.readUInt32LE(p + 24);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    const name = buf.subarray(p + 46, p + 46 + nameLen).toString(flags & 0x800 ? 'utf8' : 'latin1');
    if (flags & 1) throw new Error(`zip entry ${name} is encrypted`);
    if (csize === 0xffffffff || usize === 0xffffffff || local === 0xffffffff) throw new Error('zip64 is not supported');
    if (buf.readUInt32LE(local) !== 0x04034b50) throw new Error(`zip entry ${name} is damaged`);
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const raw = buf.subarray(start, start + csize);
    let data;
    if (method === 0) data = Buffer.from(raw);
    else if (method === 8) data = zlib.inflateRawSync(raw);
    else throw new Error(`zip entry ${name} uses compression method ${method}`);
    if (data.length !== usize || crc32(data) !== buf.readUInt32LE(p + 16)) {
      throw new Error(`zip entry ${name} fails its check`);
    }
    out.push({ name, data });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return out;
}

/** A zip of [{ name, data }], deflated, UTF-8 names. */
export function writeZip(entries) {
  const parts = [];
  const central = [];
  let offset = 0;
  // 1980-01-01 00:00, the earliest DOS date: the content, not the time, is what matters here.
  const dosTime = 0;
  const dosDate = (0 << 9) | (1 << 5) | 1;
  for (const { name, data } of entries) {
    const nameBuf = Buffer.from(name, 'utf8');
    const comp = zlib.deflateRawSync(data);
    const crc = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x800, 6);
    local.writeUInt16LE(8, 8);
    local.writeUInt16LE(dosTime, 10);
    local.writeUInt16LE(dosDate, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(comp.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);
    const head = Buffer.alloc(46);
    head.writeUInt32LE(0x02014b50, 0);
    head.writeUInt16LE(20, 4);
    head.writeUInt16LE(20, 6);
    head.writeUInt16LE(0x800, 8);
    head.writeUInt16LE(8, 10);
    head.writeUInt16LE(dosTime, 12);
    head.writeUInt16LE(dosDate, 14);
    head.writeUInt32LE(crc, 16);
    head.writeUInt32LE(comp.length, 20);
    head.writeUInt32LE(data.length, 24);
    head.writeUInt16LE(nameBuf.length, 28);
    head.writeUInt32LE(offset, 42);
    central.push(head, nameBuf);
    parts.push(local, nameBuf, comp);
    offset += local.length + nameBuf.length + comp.length;
  }
  const cd = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(cd.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, cd, end]);
}

// ---------------------------------------------------------------------------------------------------------------
// The report

/** Text attachments stay (stdout, stderr, error context, JSON); images, videos, traces and other files go. */
export function keepAttachment(a) {
  // Without parameters (application/json; charset=utf-8 is JSON).
  const type = String(a?.contentType || '')
    .toLowerCase()
    .split(';')[0]
    .trim();
  return type.startsWith('text/') || type === 'application/json' || type.endsWith('+json');
}

const kindOf = (a) => {
  const type = String(a?.contentType || '').toLowerCase();
  if (type.startsWith('image/')) return 'screenshots';
  if (type.startsWith('video/')) return 'videos';
  if (a?.name === 'trace' || type === 'application/zip') return 'traces';
  return 'other';
};

/**
 * Drops the attachments keepAttachment does not keep from one result, and renumbers the steps' attachment indexes
 * (a step that pointed only at dropped ones points at none). Returns the dropped attachments.
 */
export function stripResult(result) {
  const list = Array.isArray(result?.attachments) ? result.attachments : [];
  const map = new Map();
  const kept = [];
  const dropped = [];
  list.forEach((a, i) => {
    if (keepAttachment(a)) {
      map.set(i, kept.length);
      kept.push(a);
    } else dropped.push(a);
  });
  result.attachments = kept;
  const walk = (steps) => {
    for (const s of Array.isArray(steps) ? steps : []) {
      if (Array.isArray(s.attachments)) s.attachments = s.attachments.filter((i) => map.has(i)).map((i) => map.get(i));
      walk(s.steps);
    }
  };
  walk(result?.steps);
  return dropped;
}

/** Where the page holds its test data: a <template> (Playwright 1.4x and later) or an older script assignment. */
const DATA_FORMS = [
  { re: /(<template id="playwrightReportBase64">data:application\/zip;base64,)([A-Za-z0-9+/=]+)(<\/template>)/ },
  { re: /(window\.playwrightReportBase64\s*=\s*"data:application\/zip;base64,)([A-Za-z0-9+/=]+)(")/ }
];

/** A file of the report's data/ folder an attachment points at (one name, no folder, nothing outside the report). */
const safeDataPath = (p) => typeof p === 'string' && /^data\/[^/\\\0]{1,200}$/.test(p) && !/^data\/\.\.?$/.test(p);

/** A plain file (not a link, which could point outside the report). */
const plainFile = (f) => {
  try {
    return fs.lstatSync(f).isFile();
  } catch {
    return false;
  }
};

function sizeOf(dir) {
  let n = 0;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const f = path.join(dir, e.name);
    n += e.isDirectory() ? sizeOf(f) : fs.statSync(f).size;
  }
  return n;
}

/** The page's test data: the entries of the zip inside index.html, and where it sits in the page. */
function pageData(from) {
  const page = path.join(from, 'index.html');
  if (!fs.existsSync(page)) throw new Error(`no index.html in ${from}: not a Playwright HTML report folder`);
  const html = fs.readFileSync(page, 'utf8');
  const form = DATA_FORMS.find((f) => f.re.test(html));
  if (!form) throw new Error('index.html holds no report data this tool can read (Playwright HTML report expected)');
  const [, , b64] = html.match(form.re);
  return { html, form, entries: readZip(Buffer.from(b64, 'base64')) };
}

/**
 * What a Playwright HTML report is about, from its report.json: { startTime (ms), duration (ms), stats, projects }.
 * Throws when `dir` holds no report this module can read.
 */
export function reportInfo(dir) {
  const { entries } = pageData(path.resolve(dir));
  const e = entries.find((x) => x.name === 'report.json');
  if (!e) throw new Error('the report holds no report.json');
  const j = JSON.parse(e.data.toString('utf8'));
  const n = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
  const st = j.stats || {};
  return {
    startTime: n(j.startTime),
    duration: n(j.duration),
    stats: {
      total: n(st.total),
      expected: n(st.expected),
      unexpected: n(st.unexpected),
      flaky: n(st.flaky),
      skipped: n(st.skipped)
    },
    projects: Array.isArray(j.projectNames) ? j.projectNames.map(String).slice(0, 20) : []
  };
}

/**
 * Writes the HTML-only copy of the Playwright HTML report in `src` to `dest` (a new or empty folder). Returns
 * { tests, kept, dropped: { screenshots, videos, traces, other }, bytesBefore, bytesAfter }.
 * `inlineUpTo` (bytes, 0 = off): kept text files up to that size go into the page itself, as the report keeps a text
 * it gets as a body, so the copy is one page that needs no other file (the dashboard serves it without file access).
 */
export function stripHtmlReport(src, dest, { force = false, inlineUpTo = 0 } = {}) {
  const from = path.resolve(src);
  const to = path.resolve(dest);
  if (!fs.existsSync(path.join(from, 'index.html'))) {
    throw new Error(`no index.html in ${from}: not a Playwright HTML report folder`);
  }
  const inside = (a, b) => {
    const rel = path.relative(a, b);
    return !rel || (!rel.startsWith('..') && !path.isAbsolute(rel));
  };
  // Not in the report, and not a folder around it (force would remove the report with it).
  if (inside(from, to)) throw new Error('the copy must go outside the report folder');
  if (inside(to, from)) throw new Error('the copy folder must not hold the report');
  if (fs.existsSync(to) && fs.readdirSync(to).length) {
    if (!force) throw new Error(`${to} is not empty (use force to replace it)`);
    fs.rmSync(to, { recursive: true, force: true });
  }

  const { html, form, entries } = pageData(from);

  const dropped = { screenshots: 0, videos: 0, traces: 0, other: 0 };
  let kept = 0;
  let tests = 0;
  const keepFiles = new Set();
  const out = entries.map(({ name, data }) => {
    if (!name.endsWith('.json')) return { name, data };
    const json = JSON.parse(data.toString('utf8'));
    if (name === 'report.json') {
      // The test list: its attachment list only marks which kinds a result has (icons).
      for (const file of json.files || []) {
        for (const t of file.tests || []) {
          for (const r of t.results || []) r.attachments = (r.attachments || []).filter(keepAttachment);
        }
      }
    } else {
      for (const t of json.tests || []) {
        tests++;
        for (const r of t.results || []) {
          for (const a of stripResult(r)) dropped[kindOf(a)]++;
          for (const a of r.attachments) {
            kept++;
            // A path that is not a file of data/ (another attachments base URL, a link) is left as it is, not copied.
            if (a.path !== undefined && safeDataPath(a.path) && plainFile(path.join(from, a.path))) {
              const file = path.join(from, a.path);
              const size = inlineUpTo > 0 && a.body === undefined ? fs.statSync(file).size : -1;
              if (size >= 0 && size <= inlineUpTo) {
                a.body = fs.readFileSync(file, 'utf8');
                delete a.path;
              } else keepFiles.add(a.path);
            }
          }
        }
      }
    }
    return { name, data: Buffer.from(JSON.stringify(json), 'utf8') };
  });

  const b64Out = writeZip(out).toString('base64');
  fs.mkdirSync(path.join(to, 'data'), { recursive: true });
  fs.writeFileSync(
    path.join(to, 'index.html'),
    html.replace(form.re, (_, a, __, c) => a + b64Out + c)
  );
  for (const p of keepFiles) fs.copyFileSync(path.join(from, p), path.join(to, p));
  // Anything else at the top (icons, a custom stylesheet) comes along; the trace viewer and data/ do not, nor links.
  const noLink = (f) => {
    try {
      return !fs.lstatSync(f).isSymbolicLink();
    } catch {
      return false;
    }
  };
  for (const e of fs.readdirSync(from, { withFileTypes: true })) {
    if (['index.html', 'data', 'trace'].includes(e.name) || e.isSymbolicLink()) continue;
    fs.cpSync(path.join(from, e.name), path.join(to, e.name), { recursive: true, filter: noLink });
  }
  return { tests, kept, dropped, bytesBefore: sizeOf(from), bytesAfter: sizeOf(to) };
}
