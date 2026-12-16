/**
 * Local Agent Client
 * Connects to local CLI agent via WebSocket tunnel
 */

export class LocalAgentClient {
  constructor(tunnelUrl) {
    this.tunnelUrl = tunnelUrl || localStorage.getItem('localAgentUrl');
    this.ws = null;
    this.connected = false;
    this.messageQueue = [];
    this.listeners = {};
    this.requestId = 0;
  }

  /**
   * Connect to local agent
   */
  async connect() {
    return new Promise((resolve, reject) => {
      try {
        const wsUrl = this.tunnelUrl.replace(/^https?:\/\//, 'wss://').replace(/\/$/, '');

        console.log('🔌 Connecting to local agent:', wsUrl);

        this.ws = new WebSocket(wsUrl);

        this.ws.onopen = () => {
          console.log('✅ Connected to local agent');
          this.connected = true;
          this.emit('connected', { timestamp: new Date().toISOString() });

          // Flush queued messages
          while (this.messageQueue.length > 0) {
            const msg = this.messageQueue.shift();
            this.ws.send(JSON.stringify(msg));
          }

          resolve();
        };

        this.ws.onmessage = (event) => {
          try {
            const data = JSON.parse(event.data);
            console.log('📨 Received:', data.type);
            this.emit('message', data);
          } catch (err) {
            console.error('Failed to parse message:', err);
          }
        };

        this.ws.onerror = (error) => {
          console.error('❌ WebSocket error:', error);
          this.emit('error', error);
          reject(error);
        };

        this.ws.onclose = () => {
          console.log('❌ Disconnected from local agent');
          this.connected = false;
          this.emit('disconnected', { timestamp: new Date().toISOString() });
        };

        // Timeout after 10 seconds
        setTimeout(() => {
          if (!this.connected) {
            reject(new Error('Connection timeout'));
          }
        }, 10000);
      } catch (err) {
        reject(err);
      }
    });
  }

  /**
   * Execute CLI command
   */
  async exec(command, args = [], cwd) {
    return this.send('exec', { command, args, cwd });
  }

  /**
   * List files in directory
   */
  async listFiles(filePath) {
    return this.send('file:list', { filePath });
  }

  /**
   * Read file content
   */
  async readFile(filePath) {
    return this.send('file:read', { filePath });
  }

  /**
   * Write file content
   */
  async writeFile(filePath, content) {
    return this.send('file:write', { filePath, content });
  }

  /**
   * Delete file
   */
  async deleteFile(filePath) {
    return this.send('file:delete', { filePath });
  }

  /**
   * Send message to agent
   */
  async send(type, payload) {
    return new Promise((resolve, reject) => {
      const message = { type, ...payload };

      if (!this.connected) {
        // Queue if not connected yet
        this.messageQueue.push(message);
        reject(new Error('Not connected to local agent'));
        return;
      }

      const handler = (data) => {
        if (data.type === 'response' && data.requestType === type) {
          this.removeListener('message', handler);
          if (data.error) {
            reject(new Error(data.error));
          } else {
            resolve(data.data);
          }
        }
      };

      this.on('message', handler);
      this.ws.send(JSON.stringify(message));
    });
  }

  /**
   * Event emitter methods
   */
  on(event, callback) {
    if (!this.listeners[event]) {
      this.listeners[event] = [];
    }
    this.listeners[event].push(callback);
  }

  removeListener(event, callback) {
    if (this.listeners[event]) {
      this.listeners[event] = this.listeners[event].filter(cb => cb !== callback);
    }
  }

  emit(event, data) {
    if (this.listeners[event]) {
      this.listeners[event].forEach(callback => callback(data));
    }
  }

  /**
   * Disconnect
   */
  disconnect() {
    if (this.ws) {
      this.ws.close();
    }
  }

  /**
   * Check if connected
   */
  isConnected() {
    return this.connected;
  }

  /**
   * Store tunnel URL
   */
  setTunnelUrl(url) {
    this.tunnelUrl = url;
    localStorage.setItem('localAgentUrl', url);
  }

  /**
   * Get tunnel URL
   */
  getTunnelUrl() {
    return this.tunnelUrl;
  }
}

// Global instance
export const localAgent = new LocalAgentClient();
