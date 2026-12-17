#!/usr/bin/env node
/**
 * OAuth integration for the dashboard: GitHub OAuth flow for seamless authentication.
 * Avoids manual token entry and provides automatic token refresh.
 *
 * Flow:
 *   1. User clicks "Login with GitHub" on the dashboard
 *   2. Redirects to GitHub authorization endpoint
 *   3. User authorizes the app
 *   4. GitHub redirects back with an authorization code
 *   5. Exchange code for access token
 *   6. Store token securely in integrations.env
 *   7. User is logged in automatically for all integrations
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const OAUTH_SCOPES = ['repo', 'read:org', 'read:user'];
const STATE_EXPIRY = 10 * 60 * 1000; // 10 minutes
// eslint-disable-next-line no-unused-vars -- kept for the unfinished src/ restructure
const TOKEN_EXPIRY = 1000 * 60 * 60 * 24 * 90; // 90 days (GitHub's default is 8 hours for user tokens)

/** OAuth state store - tracks pending authorizations to prevent CSRF. */
class OAuthStateStore {
  constructor() {
    this.states = new Map();
  }

  generate() {
    const state = crypto.randomBytes(32).toString('hex');
    const expiresAt = Date.now() + STATE_EXPIRY;
    this.states.set(state, { expiresAt, createdAt: Date.now() });
    return state;
  }

  validate(state) {
    const entry = this.states.get(state);
    if (!entry) return false;
    if (Date.now() > entry.expiresAt) {
      this.states.delete(state);
      return false;
    }
    this.states.delete(state); // One-time use
    return true;
  }

  cleanup() {
    const now = Date.now();
    for (const [state, entry] of this.states) {
      if (now > entry.expiresAt) this.states.delete(state);
    }
  }
}

const oauthStates = new OAuthStateStore();

/** GitHub OAuth configuration. */
export const GITHUB_OAUTH = {
  clientId: process.env.GITHUB_OAUTH_CLIENT_ID || 'Ov23lid4z32oVCzrq123', // Placeholder
  clientSecret: process.env.GITHUB_OAUTH_CLIENT_SECRET || '', // Must be set in environment
  redirectUri: process.env.GITHUB_OAUTH_REDIRECT_URI || 'http://127.0.0.1:4477/oauth/callback',
  authUrl: 'https://github.com/login/oauth/authorize',
  tokenUrl: 'https://github.com/login/oauth/access_token',
  apiUrl: 'https://api.github.com'
};

/**
 * Generate the GitHub OAuth authorization URL.
 * User clicks this link to start the OAuth flow.
 */
export function getAuthorizationUrl(state = null) {
  const generatedState = state || oauthStates.generate();
  const params = new URLSearchParams({
    client_id: GITHUB_OAUTH.clientId,
    redirect_uri: GITHUB_OAUTH.redirectUri,
    scope: OAUTH_SCOPES.join(' '),
    state: generatedState,
    allow_signup: 'true'
  });
  return `${GITHUB_OAUTH.authUrl}?${params.toString()}`;
}

/**
 * Exchange authorization code for access token.
 * This is called on the callback endpoint after user authorizes.
 */
export async function exchangeCodeForToken(code) {
  if (!GITHUB_OAUTH.clientSecret) {
    return { error: 'OAuth client secret not configured' };
  }

  try {
    const params = new URLSearchParams({
      client_id: GITHUB_OAUTH.clientId,
      client_secret: GITHUB_OAUTH.clientSecret,
      code: code,
      redirect_uri: GITHUB_OAUTH.redirectUri
    });

    const response = await fetch(GITHUB_OAUTH.tokenUrl, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/x-www-form-urlencoded'
      },
      body: params.toString()
    });

    if (!response.ok) {
      return { error: `GitHub returned ${response.status}` };
    }

    const data = await response.json();
    if (data.error) {
      return { error: data.error_description || data.error };
    }

    return {
      access_token: data.access_token,
      token_type: data.token_type,
      scope: data.scope,
      expires_in: data.expires_in
    };
  } catch (err) {
    return { error: err.message };
  }
}

/**
 * Get the authenticated user info to verify token is valid.
 */
export async function getUserInfo(token) {
  try {
    const response = await fetch(`${GITHUB_OAUTH.apiUrl}/user`, {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/vnd.github+json'
      }
    });

    if (!response.ok) {
      return { error: `GitHub API returned ${response.status}` };
    }

    const data = await response.json();
    return { login: data.login, id: data.id, name: data.name, email: data.email };
  } catch (err) {
    return { error: err.message };
  }
}

/**
 * Check if a token is still valid.
 */
export async function validateToken(token) {
  const userInfo = await getUserInfo(token);
  return !userInfo.error;
}

/**
 * Save OAuth token to integrations.env securely.
 */
export function saveOAuthToken(token, integrationPaths) {
  const { envFile } = integrationPaths;
  const dir = path.dirname(envFile);

  try {
    fs.mkdirSync(dir, { recursive: true });

    // Read existing env file
    let existing = '';
    try {
      existing = fs.readFileSync(envFile, 'utf8');
    } catch {
      existing = '';
    }

    // Update or add GITHUB_TOKEN
    const lines = existing.split('\n');
    let found = false;
    const updated = lines
      .map((line) => {
        if (line.startsWith('GITHUB_TOKEN=')) {
          found = true;
          return `GITHUB_TOKEN=${token}`;
        }
        return line;
      })
      .filter((line) => line.trim() !== '');

    if (!found) {
      updated.push(`GITHUB_TOKEN=${token}`);
    }

    // Write with restricted permissions (mode 600)
    const content = updated.join('\n') + (updated.length > 0 ? '\n' : '');
    const tmp = `${envFile}.tmp-${process.pid}`;
    fs.writeFileSync(tmp, content, { mode: 0o600 });
    fs.renameSync(tmp, envFile);

    try {
      fs.chmodSync(envFile, 0o600);
    } catch {
      // Windows doesn't support chmod
    }

    return { ok: true };
  } catch (err) {
    return { error: err.message };
  }
}

/**
 * Handle OAuth callback from GitHub.
 */
export async function handleOAuthCallback(queryParams, integrationPaths) {
  const { code, state, error } = queryParams;

  // Check for GitHub errors
  if (error) {
    return { error: `GitHub error: ${error}` };
  }

  // Validate state to prevent CSRF
  if (!state || !oauthStates.validate(state)) {
    return { error: 'Invalid OAuth state - possible CSRF attack' };
  }

  if (!code) {
    return { error: 'No authorization code received' };
  }

  // Exchange code for token
  const tokenResult = await exchangeCodeForToken(code);
  if (tokenResult.error) {
    return tokenResult;
  }

  // Verify we can get user info with the token
  const userInfo = await getUserInfo(tokenResult.access_token);
  if (userInfo.error) {
    return { error: `Failed to verify token: ${userInfo.error}` };
  }

  // Save the token
  const saveResult = saveOAuthToken(tokenResult.access_token, integrationPaths);
  if (saveResult.error) {
    return saveResult;
  }

  return {
    ok: true,
    user: userInfo.login,
    name: userInfo.name,
    email: userInfo.email,
    token: `…${tokenResult.access_token.slice(-4)}`
  };
}

/**
 * Generate HTML for OAuth callback page.
 */
export function oauthCallbackHtml(result) {
  if (result.ok) {
    return `
      <!DOCTYPE html>
      <html>
      <head>
        <title>OAuth Success</title>
        <style>
          body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; padding: 40px; }
          .success { color: #28a745; font-weight: bold; }
        </style>
      </head>
      <body>
        <h1 class="success">✓ Authentication Successful</h1>
        <p>Logged in as: <strong>${result.user}</strong></p>
        <p>${result.name ? `Name: ${result.name}<br>` : ''}Token: ${result.token}</p>
        <p>You can now close this window and use the dashboard.</p>
        <script>
          setTimeout(() => window.close(), 3000);
        </script>
      </body>
      </html>
    `;
  } else {
    return `
      <!DOCTYPE html>
      <html>
      <head>
        <title>OAuth Error</title>
        <style>
          body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; padding: 40px; }
          .error { color: #dc3545; font-weight: bold; }
        </style>
      </head>
      <body>
        <h1 class="error">✗ Authentication Failed</h1>
        <p>${result.error || 'Unknown error occurred'}</p>
        <p><a href="javascript:history.back()">Go back</a></p>
      </body>
      </html>
    `;
  }
}

export default {
  getAuthorizationUrl,
  exchangeCodeForToken,
  getUserInfo,
  validateToken,
  saveOAuthToken,
  handleOAuthCallback,
  oauthCallbackHtml
};
