import http from 'http';
import WebSocket, { WebSocketServer } from 'ws';
import { exec, spawn } from 'child_process';
import { promisify } from 'util';
import path from 'path';
import fs from 'fs';
import os from 'os';

const execAsync = promisify(exec);
const PORT = process.env.PORT || 3000;

// Detect available CLIs
const detectCLIs = async () => {
  const clis = {
    cursor: false,
    claude: false,
    npm: false,
    node: false,
    git: false
  };

  for (const cli of Object.keys(clis)) {
    try {
      await execAsync(`${cli} --version`, { timeout: 5000 });
      clis[cli] = true;
      console.log(`✅ ${cli} detected`);
    } catch (err) {
      console.log(`❌ ${cli} not found`);
    }
  }

  return clis;
};

// Execute CLI commands
const executeCLI = async (command, args, cwd = process.cwd()) => {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd,
      shell: true,
      stdio: ['pipe', 'pipe', 'pipe']
    });

    let stdout = '';
    let stderr = '';

    child.stdout.on('data', (data) => {
      stdout += data.toString();
    });

    child.stderr.on('data', (data) => {
      stderr += data.toString();
    });

    child.on('close', (code) => {
      resolve({
        code,
        stdout,
        stderr,
        success: code === 0
      });
    });

    child.on('error', (err) => {
      reject(err);
    });
  });
};

// File operations
const fileOps = {
  list: async (dir = process.cwd()) => {
    try {
      const files = fs.readdirSync(dir);
      return { success: true, files, dir };
    } catch (err) {
      return { success: false, error: err.message };
    }
  },

  read: async (filePath) => {
    try {
      const content = fs.readFileSync(filePath, 'utf-8');
      return { success: true, content, path: filePath };
    } catch (err) {
      return { success: false, error: err.message };
    }
  },

  write: async (filePath, content) => {
    try {
      fs.writeFileSync(filePath, content, 'utf-8');
      return { success: true, path: filePath };
    } catch (err) {
      return { success: false, error: err.message };
    }
  },

  delete: async (filePath) => {
    try {
      fs.unlinkSync(filePath);
      return { success: true, path: filePath };
    } catch (err) {
      return { success: false, error: err.message };
    }
  }
};

// WebSocket server
const server = http.createServer((req, res) => {
  if (req.url === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ status: 'ok', timestamp: new Date().toISOString() }));
  } else {
    res.writeHead(404);
    res.end('Not found');
  }
});

const wss = new WebSocketServer({ server });

wss.on('connection', async (ws) => {
  console.log('✅ Client connected');

  // Send available CLIs
  const clis = await detectCLIs();
  ws.send(JSON.stringify({
    type: 'init',
    data: { clis, cwd: process.cwd(), home: os.homedir() }
  }));

  ws.on('message', async (message) => {
    try {
      const request = JSON.parse(message);
      const { type, command, args, filePath, content, cwd } = request;

      let response;

      switch (type) {
        case 'exec':
          response = await executeCLI(command, args || [], cwd);
          break;

        case 'file:list':
          response = await fileOps.list(filePath || cwd);
          break;

        case 'file:read':
          response = await fileOps.read(filePath);
          break;

        case 'file:write':
          response = await fileOps.write(filePath, content);
          break;

        case 'file:delete':
          response = await fileOps.delete(filePath);
          break;

        default:
          response = { error: 'Unknown command type' };
      }

      ws.send(JSON.stringify({
        type: 'response',
        requestType: type,
        data: response,
        timestamp: new Date().toISOString()
      }));
    } catch (err) {
      console.error('Error:', err.message);
      ws.send(JSON.stringify({
        type: 'error',
        error: err.message,
        timestamp: new Date().toISOString()
      }));
    }
  });

  ws.on('close', () => {
    console.log('❌ Client disconnected');
  });
});

server.listen(PORT, () => {
  console.log(`\n🚀 Local Agent Server running on port ${PORT}`);
  console.log(`📍 WebSocket: ws://localhost:${PORT}`);
  console.log('\n📡 Setup tunnel with one of these:\n`);
  console.log(`   ngrok http ${PORT}`);
  console.log(`   cloudflare tunnel --url http://localhost:${PORT}\n`);
});
