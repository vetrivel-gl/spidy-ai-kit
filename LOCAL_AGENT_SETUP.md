# Local Agent Setup Guide

This guide walks you through connecting your local CLI tools to the Spidy AI Kit browser dashboard via a secure tunnel.

## Overview

```
Your Local Machine              Browser Dashboard
┌──────────────────┐           (Netlify)
│ Cursor CLI       │           ┌────────────────┐
│ Claude CLI       │◄─Tunnel──►│ Terminal UI    │
│ npm/git/node     │ (HTTPS)   │ File Browser   │
│ Local Agent      │           │ Command Exec   │
└──────────────────┘           └────────────────┘
```

## Step 1: Start Local Agent Server

### 1a. Install dependencies
```bash
cd c:\aiKit\local-agent
npm install
```

### 1b. Start the server
```bash
npm start
```

You should see:
```
🚀 Local Agent Server running on port 3000
📍 WebSocket: ws://localhost:3000

📡 Setup tunnel with one of these:

   ngrok http 3000
   cloudflare tunnel --url http://localhost:3000
```

✅ Keep this terminal **open and running**

## Step 2: Create Secure Tunnel

### Option A: Using ngrok (Recommended)

**Install ngrok** (if not already installed):
```bash
# Download from https://ngrok.com/download
# Or if you have npm:
npm install -g ngrok
```

**Start tunnel:**
```bash
ngrok http 3000
```

Output:
```
Forwarding    https://abc123def.ngrok.io -> http://localhost:3000
```

✅ Copy the HTTPS URL (e.g., `https://abc123def.ngrok.io`)

### Option B: Using Cloudflare Tunnel

**Install Cloudflare Tunnel:**
```bash
# Download: https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/
cloudflare tunnel --url http://localhost:3000
```

✅ Copy the tunnel URL provided

## Step 3: Configure Dashboard

1. **Go to your deployed dashboard:** https://spidy-ai-kit.netlify.app
2. **Go to Settings** → **Local Agent** (or similar tab)
3. **Enter tunnel URL:**
   - Paste your ngrok/Cloudflare URL
   - Example: `https://abc123def.ngrok.io`
4. **Click "Connect"**

You should see:
```
✅ Connected to local agent
🔌 Available CLIs:
   ✓ Cursor CLI
   ✓ Claude CLI
   ✓ npm
   ✓ git
```

## Step 4: Use in Dashboard

Once connected, you can:

### Run Commands
```bash
# In Terminal UI
> cursor --help
> claude --version
> npm install express
> git status
```

### File Operations
- Browse local files
- Read/edit files
- Create/delete files
- Execute scripts

### CLI Integration
- Run test commands
- Execute npm scripts
- Git operations
- Cursor/Claude operations

## Keeping It Running

### For Development
Just keep the terminal open:
```bash
npm start
```

### For Longer Sessions
Use a process manager:

**Option 1: PM2**
```bash
npm install -g pm2
pm2 start c:\aiKit\local-agent\server.mjs
pm2 logs
```

**Option 2: Forever**
```bash
npm install -g forever
forever start c:\aiKit\local-agent\server.mjs
```

**Option 3: Windows Task Scheduler**
Create a batch file to auto-start on login

## Troubleshooting

### "Cannot connect to local agent"
- Check local agent server is running
- Check tunnel is active
- Verify tunnel URL in dashboard settings

### "CLI not detected"
- Ensure CLI is installed: `cursor --version`
- Restart local agent: `npm start`
- Check PATH includes the CLI directory

### "WebSocket connection fails"
```bash
# Test connection locally first
curl http://localhost:3000/health

# Check tunnel is active
ngrok status
```

### "Commands timeout"
- Increase timeout in settings
- Check local agent logs for errors
- Try a simple command first: `echo "test"`

## Security Checklist

✅ **Before production use:**
- [ ] Enable authentication in dashboard (coming soon)
- [ ] Use HTTPS for tunnel (ngrok/Cloudflare both use HTTPS)
- [ ] Never share tunnel URL publicly
- [ ] Keep local agent behind firewall
- [ ] Update CLIs regularly

## Architecture Details

### Local Agent Server (`local-agent/server.mjs`)
- Listens on `localhost:3000`
- Detects available CLIs
- Executes commands safely
- Manages file operations
- Provides WebSocket API

### Browser Client (`dashboard/public/local-agent-client.mjs`)
- Connects via tunnel
- Sends commands to local agent
- Receives output/responses
- Handles disconnections

### Tunnel (ngrok/Cloudflare)
- Encrypts all traffic (HTTPS)
- Exposes local server safely
- No ports opened to public

## API Reference

### Execute Command
```javascript
const result = await localAgent.exec('git', ['status']);
// Returns: { code, stdout, stderr, success }
```

### File Operations
```javascript
// List files
const files = await localAgent.listFiles('/path/to/dir');

// Read file
const content = await localAgent.readFile('/path/to/file.txt');

// Write file
await localAgent.writeFile('/path/to/file.txt', 'content');

// Delete file
await localAgent.deleteFile('/path/to/file.txt');
```

## Next Steps

1. ✅ Local agent running
2. ✅ Tunnel active
3. ✅ Dashboard connected
4. ⏳ Build terminal UI in dashboard
5. ⏳ Add authentication
6. ⏳ Create command history
7. ⏳ Add file browser UI

Need help? Check logs in both terminals for errors!
