/**
 * Git host helpers shared by /ship and the PR review-comment script.
 * GitHub only (test automation hosts its repos on GitHub). Tokens come from env only.
 */
import { spawnSync } from 'node:child_process';
import { githubApiBase as normalizeGitHubApiBase } from './integration-lib.mjs';

export function git(args) {
  return spawnSync('git', ['-c', 'credential.helper=', '-c', 'core.askPass=', ...args], {
    cwd: process.cwd(),
    encoding: 'utf8',
    timeout: 20_000,
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'Never' }
  });
}

export function gitOut(args) {
  const result = git(args);
  return result.status === 0 ? (result.stdout || '').trim() : '';
}

export function parseGitHubRemote(remote) {
  if (!remote) return { host: '', owner: '', repo: '' };
  const ssh = remote.match(/git@([^:]+):([^/]+)\/(.+?)(?:\.git)?$/);
  if (ssh) return { host: `https://${ssh[1]}`, owner: ssh[2], repo: ssh[3] };
  const https = remote.match(/https?:\/\/([^/]+)\/([^/]+)\/(.+?)(?:\.git)?$/);
  if (https) return { host: `https://${https[1]}`, owner: https[2], repo: https[3] };
  return { host: '', owner: '', repo: '' };
}

export function detectHost(remote) {
  const url = remote || '';
  if (/github\.com/i.test(url)) return 'github';
  // GitHub Enterprise: git@host:owner/repo or https://host/owner/repo
  if (/^git@[^:]+:[^/]+\/[^/]+/.test(url) || /^https?:\/\/[^/]+\/[^/]+\/[^/]+/.test(url)) return 'github';
  return 'unknown';
}

export function githubToken() {
  return process.env.GITHUB_TOKEN || process.env.GITHUB_PERSONAL_ACCESS_TOKEN || '';
}

/** REST API base. A saved or given website URL (https://github.com, an Enterprise host) is normalized. */
export function githubApiBase(host) {
  return normalizeGitHubApiBase(process.env.GITHUB_API_URL || host);
}

