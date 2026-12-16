/**
 * Cloud Configuration Module
 *
 * Detects local vs cloud mode and provides appropriate API layer.
 * Allows the dashboard to run in both environments.
 */

// Detect environment
const isCloudMode = () => {
  // Cloud mode indicators:
  // 1. Running on https:// (deployed)
  // 2. REACT_APP_MODE env var set to 'remote'
  // 3. window.location.hostname is not localhost
  return (
    window.location.protocol === 'https:' ||
    window.__CLOUD_MODE__ === true ||
    (window.location.hostname !== 'localhost' && window.location.hostname !== '127.0.0.1')
  );
};

// Get API base URL (for cloud mode)
const getApiBaseUrl = () => {
  if (window.__AGENT_URL__) return window.__AGENT_URL__;

  // Try environment variable (Netlify/Vercel)
  if (typeof process !== 'undefined' && process.env.REACT_APP_AGENT_URL) {
    return process.env.REACT_APP_AGENT_URL;
  }

  // Try window global (set in HTML)
  if (window.AGENT_URL) return window.AGENT_URL;

  // Default fallback
  return window.location.origin.replace('http', 'ws') + '/agent-connect';
};

/**
 * Local Data API (direct calls to server.mjs endpoints)
 */
class LocalDataAPI {
  async getSettings() {
    const res = await fetch('/api/settings');
    if (!res.ok) throw new Error('Failed to fetch settings');
    const data = await res.json();
    return data;
  }

  async getRepos() {
    const res = await fetch('/api/repos');
    if (!res.ok) throw new Error('Failed to fetch repos');
    return await res.json();
  }

  async getReviews() {
    const res = await fetch('/api/reviews');
    if (!res.ok) throw new Error('Failed to fetch reviews');
    return await res.json();
  }

  async getHistory() {
    const res = await fetch('/api/history');
    if (!res.ok) throw new Error('Failed to fetch history');
    return await res.json();
  }

  async getRuleIdeas() {
    const res = await fetch('/api/rule-ideas');
    if (!res.ok) throw new Error('Failed to fetch rule ideas');
    return await res.json();
  }

  async getUsageSummary(days = 30) {
    const res = await fetch(`/api/usage?days=${days}`);
    if (!res.ok) throw new Error('Failed to fetch usage summary');
    return await res.json();
  }

  async executeAction(action, params = {}) {
    const res = await fetch('/api/execute', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, params })
    });
    if (!res.ok) throw new Error(`Failed to execute action: ${action}`);
    return await res.json();
  }
}

/**
 * Cloud Data API (uses WebSocket client + REST)
 */
class CloudDataAPI {
  constructor(agentClient) {
    this.agent = agentClient;
  }

  async getSettings() {
    const res = await fetch('/api/settings');
    if (!res.ok) throw new Error('Failed to fetch settings');
    return await res.json();
  }

  async getRepos() {
    const res = await fetch('/api/repos');
    if (!res.ok) throw new Error('Failed to fetch repos');
    return await res.json();
  }

  async getReviews() {
    const res = await fetch('/api/reviews');
    if (!res.ok) throw new Error('Failed to fetch reviews');
    return await res.json();
  }

  async getHistory() {
    const res = await fetch('/api/history');
    if (!res.ok) throw new Error('Failed to fetch history');
    return await res.json();
  }

  async getRuleIdeas() {
    const res = await fetch('/api/rule-ideas');
    if (!res.ok) throw new Error('Failed to fetch rule ideas');
    return await res.json();
  }

  async getUsageSummary(days = 30) {
    const res = await fetch(`/api/usage?days=${days}`);
    if (!res.ok) throw new Error('Failed to fetch usage summary');
    return await res.json();
  }

  async executeAction(action, params = {}) {
    if (!this.agent) throw new Error('Agent not connected');
    return await this.agent.send(action, params);
  }

  async readFile(path) {
    return await this.agent.readFile(path);
  }

  async listFiles(path) {
    return await this.agent.listFiles(path);
  }

  async listRepos(root) {
    return await this.agent.listRepos(root);
  }

  async runCommand(command, cwd) {
    return await this.agent.runCommand(command, cwd);
  }

  async runClaudeCommand(args, cwd) {
    return await this.agent.runClaudeCommand(args, cwd);
  }
}

/**
 * Initialize the appropriate API based on environment
 */
export async function initializeDataAPI() {
  const cloudMode = isCloudMode();

  window.__CLOUD_MODE__ = cloudMode;

  if (cloudMode) {
    console.log('🌐 Cloud mode detected. Attempting to connect to local agent...');

    try {
      // Dynamically import ws-client
      const { default: AgentClient } = await import('./ws-client.mjs');

      const agentUrl = getApiBaseUrl();
      const agent = new AgentClient(agentUrl);

      // Connect to agent
      try {
        await agent.connect();
        console.log('✅ Connected to local agent');

        // Store for global access
        window.__AGENT__ = agent;

        // Return cloud API
        return new CloudDataAPI(agent);
      } catch (err) {
        console.warn('⚠️  Could not connect to local agent, falling back to server API:', err.message);
        // Fall back to local API
        return new LocalDataAPI();
      }
    } catch (err) {
      console.warn('⚠️  Cloud mode setup failed, using server API instead:', err.message);
      // Fall back to local API
      return new LocalDataAPI();
    }
  } else {
    console.log('🖥️  Local mode detected. Using direct server API.');

    // Return local API
    return new LocalDataAPI();
  }
}

/**
 * Get the current data API instance
 */
export function getDataAPI() {
  if (!window.__DATA_API__) {
    throw new Error('Data API not initialized. Call initializeDataAPI first.');
  }
  return window.__DATA_API__;
}

/**
 * Set the data API instance
 */
export function setDataAPI(api) {
  window.__DATA_API__ = api;
}

/**
 * Check if running in cloud mode
 */
export function isCloud() {
  return window.__CLOUD_MODE__ === true;
}

/**
 * Get agent instance (cloud mode only)
 */
export function getAgent() {
  return window.__AGENT__ || null;
}

/**
 * Utility to show connection status
 */
export function showConnectionStatus() {
  const container = document.getElementById('sync');
  if (!container) return;

  const cloudMode = isCloud();
  const agent = getAgent();

  if (!cloudMode) {
    container.innerHTML = '📡 Local';
    container.title = 'Running in local mode';
    return;
  }

  if (agent?.isConnected) {
    container.innerHTML = '🟢 Connected';
    container.title = 'Connected to local agent';
  } else {
    container.innerHTML = '🔴 Disconnected';
    container.title = 'Waiting for agent connection';
  }

  // Update on connection changes
  if (agent) {
    agent.on('connect', () => {
      if (container) {
        container.innerHTML = '🟢 Connected';
        container.title = 'Connected to local agent';
      }
    });

    agent.on('disconnect', () => {
      if (container) {
        container.innerHTML = '🔴 Disconnected';
        container.title = 'Waiting for agent reconnection';
      }
    });
  }
}

export default {
  initializeDataAPI,
  getDataAPI,
  setDataAPI,
  isCloud,
  getAgent,
  showConnectionStatus,
  isCloudMode,
  getApiBaseUrl
};
