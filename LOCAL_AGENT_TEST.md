# Local Agent Connectivity Test Guide

Before building the full dashboard UI, let's test the connectivity to ensure everything works.

## Test Overview

We'll test:
1. ✅ Local agent server startup
2. ✅ Tunnel creation (ngrok/Cloudflare)
3. ✅ WebSocket connection from browser
4. ✅ CLI detection and execution
5. ✅ File operations

## Step 1: Start Local Agent Server

### Terminal 1 - Local Agent
```bash
cd c:\aiKit\local-agent
npm install
npm start
```

Expected output:
```
🚀 Local Agent Server running on port 3000
📍 WebSocket: ws://localhost:3000

📡 Setup tunnel with one of these:

   ngrok http 3000
   cloudflare tunnel --url http://localhost:3000
```

✅ **Keep this terminal open**

## Step 2: Create Tunnel

### Terminal 2 - Tunnel (ngrok example)

**Install ngrok first:**
```bash
# Download from https://ngrok.com/download
# Or via Chocolatey:
choco install ngrok
```

**Start tunnel:**
```bash
ngrok http 3000
```

Expected output:
```
Session Status                online
Account                       your-email@example.com
Version                       3.0.0
Region                        us (United States)
Latency                       45ms
Web Interface                 http://127.0.0.1:4040
Forwarding                    https://abc123def.ngrok.io -> http://localhost:3000
```

✅ **Copy the HTTPS URL:** `https://abc123def.ngrok.io`

## Step 3: Test with Browser

### Option A: Local Test (Simple)

```bash
# Terminal 3 - Serve test file
cd c:\aiKit\local-agent
python -m http.server 8000
```

Then open: `http://localhost:8000/test.html`

### Option B: Test from Dashboard

If your dashboard is already deployed:
1. Open: https://spidy-ai-kit.netlify.app
2. Open Developer Console (F12 → Console tab)
3. Run:

```javascript
// Import client
import { LocalAgentClient } from './local-agent-client.mjs';

// Connect (replace with your tunnel URL)
const client = new LocalAgentClient('https://abc123def.ngrok.io');
await client.connect();

// Test a command
const result = await client.exec('git', ['--version']);
console.log(result);
```

## Step 4: Run Tests

### Using test.html

1. Enter tunnel URL: `https://abc123def.ngrok.io`
2. Click **Connect**
3. You should see: ✅ Connected to local agent
4. Available CLIs should appear

### Test Commands

Click the test buttons in order:

```
1. Test: git --version           → ✅ Should show git version
2. Test: npm --version           → ✅ Should show npm version  
3. Test: node --version          → ✅ Should show node version
4. Test: cursor --help           → ✅ Or ❌ if Cursor not installed
5. Test: claude --version        → ✅ Or ❌ if Claude CLI not installed
6. Test: echo                    → ✅ Should echo message
```

### Expected Results

```
✅ Connected to local agent
✅ Available CLIs:
   ✓ git
   ✓ npm
   ✓ node
   ✗ cursor (not installed)
   ✗ claude (not installed)

✅ Commands execute successfully
✅ File operations work
```

## Step 5: Verify Each Feature

### 1. Connection
```
Status: ✅ Connected
Message: "✅ Connected to local agent"
```

### 2. CLI Detection
```
Available CLIs shown with ✅ or ❌
```

### 3. Command Execution
```
Activity Log shows:
"[info] Running: git --version"
"[success] ✅ Success (exit code: 0)"
"[info] Output: git version 2.x.x"
```

### 4. File Operations
```
Enter path: "."
Click "List Files"
Activity Log shows:
"[success] ✅ Found X items"
"[info] Files: local-agent, dashboard, ..."
```

## Troubleshooting

### "Connecting... hangs or times out"

**Check:**
1. Local agent running? (Terminal 1 showing "WebSocket: ws://localhost:3000")
2. Tunnel active? (Terminal 2 showing "Forwarding: https://...")
3. Tunnel URL correct? (Should start with https://)
4. Firewall blocking? (Temporarily disable to test)

**Fix:**
```bash
# Restart local agent
npm start

# Restart tunnel
ngrok http 3000

# Try local test first
# Edit test.html to use ws://localhost:3000 instead
```

### "Connected but commands fail"

**Check:**
1. CLI installed? (`git --version` in cmd)
2. In PATH? (`echo %PATH%`)
3. Agent logs show errors?

**Fix:**
```bash
# Test CLI directly
git --version
npm --version

# If works locally but fails in agent, it's a PATH issue
# Restart agent after installing CLI
```

### "WebSocket connection refused"

**Check:**
1. Is local agent really running?
2. Is port 3000 available?
3. Any firewall/antivirus blocking?

**Fix:**
```bash
# Check if port is in use
netstat -ano | findstr :3000

# Kill process using port
taskkill /PID <PID> /F

# Restart agent
npm start
```

### "CORS or SSL errors"

**This is expected for local testing**

ngrok and Cloudflare provide HTTPS tunnels, which should work. If you see SSL errors:

1. ngrok tunnels should be HTTPS (not HTTP)
2. Check browser console for exact error
3. Try refreshing the page

## Success Checklist

Before moving to dashboard UI:

- [ ] Local agent server started successfully
- [ ] Tunnel created and URL copied
- [ ] Browser connects to agent (✅ Connected shown)
- [ ] At least one CLI detected (✅ in list)
- [ ] Commands execute successfully
- [ ] File operations work (list/read)
- [ ] Activity log shows all operations
- [ ] No errors in browser console
- [ ] No errors in local agent terminal

## Next Steps

Once all tests pass:

✅ **Connectivity verified!**

Ready to build:
1. Terminal UI component
2. Settings panel for tunnel URL
3. Command history/results display
4. File browser interface

## Tips

- **Keep tunnel running** while developing
- **Tunnel URL changes on restart** - update test when you restart ngrok
- **Local testing first** using `ws://localhost:3000` before HTTPS
- **Check logs in both terminals** for debugging
- **Use browser DevTools** (F12 → Network tab) to debug WebSocket

Need help? Check both terminal windows for error messages!
