#!/usr/bin/env node
/**
 * Review comments on this branch's open pull request. No model. Reads only — never replies or resolves.
 *
 *   node <ai-kit>/scripts/run-pr-comments.mjs              PR found from the current branch
 *   node <ai-kit>/scripts/run-pr-comments.mjs --pr 42      a given PR number / id
 *
 * GitHub (origin on GitHub, needs GITHUB_TOKEN): inline review comments, review bodies, PR conversation.
 * Writes docs/reports/<TICKET>-review-comments.md — the input for fixing the review comments (`/qa <TICKET> fix`).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { detectHost, githubApiBase, githubToken, gitOut, parseGitHubRemote } from './git-host.mjs';
import { maskSecrets } from './run-qa-triage.mjs';
import { ticketKey } from './run-meta.mjs';

const clean = (t) =>
  maskSecrets(
    String(t || '')
      .replace(/\r\n/g, '\n')
      .trim()
  ).slice(0, 1500);

async function getJson(url, headers, opts = {}) {
  const res = await fetch(url, { headers, signal: AbortSignal.timeout(20000), ...opts });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url.replace(/\?.*$/, '')}`);
  return opts.withLink ? { json: await res.json(), link: res.headers.get('link') || '' } : res.json();
}

/** Next page URL from a GitHub `Link` header, or null. */
export function nextLink(link) {
  const m = String(link || '')
    .split(',')
    .map((p) => p.match(/<([^>]+)>\s*;\s*rel="next"/))
    .find(Boolean);
  return m ? m[1] : null;
}

/** Every page of a GitHub list endpoint (follows `Link: rel="next"`, capped at 20 pages). */
async function getAllGitHub(url, headers) {
  const out = [];
  let next = url;
  for (let i = 0; next && i < 20; i++) {
    const { json, link } = await getJson(next, headers, { withLink: true });
    out.push(...(Array.isArray(json) ? json : []));
    next = nextLink(link);
  }
  return out;
}

/**
 * GitHub's REST API does not say whether a review thread is resolved; GraphQL does. Map each inline
 * comment id → { resolved, outdated }. Returns null when GraphQL cannot be read (then the output says so).
 */
async function githubThreadStates({ api, owner, repo, number, headers }) {
  const gql = api.endsWith('/api/v3') ? api.replace(/\/api\/v3$/, '/api/graphql') : `${api.replace(/\/$/, '')}/graphql`;
  const query =
    'query($o:String!,$r:String!,$n:Int!,$a:String){repository(owner:$o,name:$r){pullRequest(number:$n){reviewThreads(first:100,after:$a){pageInfo{hasNextPage endCursor} nodes{isResolved isOutdated comments(first:100){nodes{databaseId}}}}}}}';
  const map = new Map();
  let after = null;
  try {
    for (let i = 0; i < 20; i++) {
      const res = await getJson(
        gql,
        { ...headers, 'Content-Type': 'application/json' },
        {
          method: 'POST',
          body: JSON.stringify({ query, variables: { o: owner, r: repo, n: Number(number), a: after } })
        }
      );
      const threads = res?.data?.repository?.pullRequest?.reviewThreads;
      if (!threads) return null;
      for (const t of threads.nodes || []) {
        for (const c of t.comments?.nodes || []) {
          map.set(c.databaseId, { resolved: t.isResolved, outdated: t.isOutdated });
        }
      }
      if (!threads.pageInfo?.hasNextPage) break;
      after = threads.pageInfo.endCursor;
    }
    return map;
  } catch {
    return null;
  }
}

/** GitHub → normalized comments. */
export function fromGitHub({ inline = [], reviews = [], conversation = [], threads = null }) {
  const out = [];
  const byId = new Map();
  for (const c of inline) {
    const t = threads?.get(c.id);
    const state = t?.resolved
      ? 'resolved'
      : t?.outdated || ((c.position === null || c.position === undefined) && (c.line === null || c.line === undefined))
        ? 'outdated'
        : 'open';
    const item = {
      id: c.id,
      kind: 'inline',
      author: c.user?.login || '?',
      file: c.path,
      line: c.line ?? c.original_line ?? null,
      body: clean(c.body),
      state,
      replies: []
    };
    byId.set(c.id, item);
    if (c.in_reply_to_id && byId.has(c.in_reply_to_id)) {
      byId.get(c.in_reply_to_id).replies.push(`${item.author}: ${item.body}`);
    } else out.push(item);
  }
  for (const r of reviews) {
    if (r.body && r.body.trim()) {
      out.push({
        id: r.id,
        kind: `review (${String(r.state || '')
          .toLowerCase()
          .replace('_', ' ')})`,
        author: r.user?.login || '?',
        file: null,
        line: null,
        body: clean(r.body),
        state: 'open',
        replies: []
      });
    }
  }
  for (const c of conversation) {
    out.push({
      id: c.id,
      kind: 'conversation',
      author: c.user?.login || '?',
      file: null,
      line: null,
      body: clean(c.body),
      state: 'open',
      replies: []
    });
  }
  return out;
}

export function formatComments(pr, comments) {
  const open = comments.filter((c) => c.state === 'open');
  const lines = [
    `# Review comments — ${pr.title || `PR ${pr.id}`}`,
    '',
    `${pr.url || ''}`.trim(),
    '',
    `${comments.length} comment(s) · open ${open.length} · resolved ${comments.filter((c) => c.state === 'resolved').length} · outdated ${comments.filter((c) => c.state === 'outdated').length}`,
    ''
  ];
  if (!open.length) return [...lines, 'Nothing open to address.'].join('\n');
  lines.push('## To address', '');
  open.forEach((c, i) => {
    lines.push(
      `### ${i + 1}. ${c.file ? `\`${c.file}${c.line ? `:${c.line}` : ''}\`` : c.kind} — ${c.author}${c.kind === 'task' ? ' (task)' : ''}`,
      '',
      c.body
        .split('\n')
        .map((l) => `> ${l}`)
        .join('\n')
    );
    if (c.replies.length) lines.push('', ...c.replies.map((r) => `- reply: ${r.split('\n')[0]}`));
    lines.push('');
  });
  return lines.join('\n');
}

async function main() {
  const args = process.argv.slice(2);
  const prArg = args.includes('--pr') ? args[args.indexOf('--pr') + 1] : null;
  const branch = gitOut(['branch', '--show-current']);
  const ticket = ticketKey(branch) || branch.replace(/[^\w.-]+/g, '-') || 'pr';
  const remote = gitOut(['remote', 'get-url', 'origin']);
  let pr;
  let comments;
  let note = '';
  try {
    if (detectHost(remote) === 'github') {
      const { host, owner, repo } = parseGitHubRemote(remote);
      if (!githubToken()) {
        console.log('GITHUB_TOKEN is not set — run `/setup integrations yes`.');
        return 1;
      }
      const api = `${githubApiBase(host)}/repos/${owner}/${repo}`;
      const headers = {
        Authorization: `Bearer ${githubToken()}`,
        Accept: 'application/vnd.github+json',
        'User-Agent': 'ai-kit-pr-comments'
      };
      const number =
        prArg ||
        (await getJson(`${api}/pulls?head=${encodeURIComponent(`${owner}:${branch}`)}&state=open`, headers))[0]?.number;
      if (!number) {
        console.log(`No open pull request for ${branch}. Open one with \`/ship yes\`.`);
        return 1;
      }
      const info = await getJson(`${api}/pulls/${number}`, headers);
      pr = { id: number, title: info.title, url: info.html_url };
      const threads = await githubThreadStates({ api: githubApiBase(host), owner, repo, number, headers });
      if (!threads) note = 'GitHub thread resolution could not be read — resolved threads may be listed as open.';
      comments = fromGitHub({
        inline: await getAllGitHub(`${api}/pulls/${number}/comments?per_page=100`, headers),
        reviews: await getAllGitHub(`${api}/pulls/${number}/reviews?per_page=100`, headers),
        conversation: await getAllGitHub(`${api}/issues/${number}/comments?per_page=100`, headers),
        threads
      });
    } else {
      console.log('origin is not a GitHub remote — review comments are read from GitHub only.');
      return 1;
    }
  } catch (e) {
    console.log(
      e.name === 'TimeoutError'
        ? 'No answer in 20 s. Check VPN and the host.'
        : `Could not read the pull request: ${e.message}`
    );
    return 1;
  }
  const text = formatComments(pr, comments) + (note ? `\n\n_${note}_` : '');
  const rel = `docs/reports/${ticket}-review-comments.md`;
  fs.mkdirSync(path.join(process.cwd(), 'docs', 'reports'), { recursive: true });
  fs.writeFileSync(path.join(process.cwd(), rel), `${text}\n`);
  const open = comments.filter((c) => c.state === 'open');
  console.log(text.split('\n## To address')[0].trim());
  if (note) console.log(`\n${note}`);
  if (open.length) {
    console.log('\n| # | Where | From | Comment |\n|---|---|---|---|');
    open
      .slice(0, 15)
      .forEach((c, i) =>
        console.log(
          `| ${i + 1} | ${c.file ? `${c.file}${c.line ? `:${c.line}` : ''}` : c.kind} | ${c.author} | ${c.body.split('\n')[0].replace(/\|/g, '/').slice(0, 90)} |`
        )
      );
  }
  console.log(
    `\nSaved: ${rel}\n\nWhat next?\n1. \`/qa ${ticket} fix\` — preview fixes for the open comments\n2. \`stop\``
  );
  return 0;
}

const entry = process.argv[1] ? path.resolve(process.argv[1]) : '';
if (entry === fileURLToPath(import.meta.url)) main().then((c) => process.exit(c));
