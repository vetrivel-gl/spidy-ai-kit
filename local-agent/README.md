# Spidy Local Agent

Connect your local CLI tools (Cursor, Claude, npm, git) to the browser dashboard via secure tunnel.

## Setup

### 1. Install dependencies
```bash
cd local-agent
npm install
```

### 2. Start local agent server
```bash
npm start
```

Output:
```
🚀 Local Agent Server running on port 3000
📍 WebSocket: ws://localhost:3000

📡 Setup tunnel with one of these:

   ngrok http 3000
   cloudflare tunnel --url http://localhost:3000
```

### 3. Create secure tunnel

**Option A: Using ngrok (easiest)**
```bash
ngrok http 3000
```

Copy the HTTPS URL (e.g., `https://abc123.ngrok.io`)

**Option B: Using Cloudflare Tunnel**
```bash
cloudflare tunnel --url http://localhost:3000
```

### 4. Configure dashboard

In browser dashboard:
1. Go to **Settings** → **Agent Connection**
2. Enter tunnel URL: `https://abc123.ngrok.io`
3. Click **Connect**
4. Should see: ✅ "Connected to local agent"

## Supported Commands

### CLI Execution
```json
{
  "type": "exec",
  "command": "cursor",
  "args": ["--help"],
  "cwd": "/path/to/project"
}
```

### File Operations
```json
{
  "type": "file:list",
  "filePath": "/path/to/dir"
}
```

```json
{
  "type": "file:read",
  "filePath": "/path/to/file.txt"
}
```

```json
{
  "type": "file:write",
  "filePath": "/path/to/file.txt",
  "content": "new content"
}
```

## Supported CLIs

- ✅ Cursor CLI
- ✅ Claude CLI  
- ✅ npm/node
- ✅ git
- ✅ Custom shell commands

## Security Notes

⚠️ **Important:**
- Local agent listens on localhost only (not exposed)
- Tunnel service (ngrok/Cloudflare) encrypts traffic
- Authentication to be implemented
- Never share tunnel URLs publicly

## Troubleshooting

**"Cannot find CLI"**
- Ensure CLI is installed and in PATH
- Restart agent server after installing

**"WebSocket connection failed"**
- Check tunnel is running
- Verify URL in dashboard settings
- Check firewall/network

**"Connection timeout"**
- Tunnel might be down
- Restart: `npm start`
- Regenerate tunnel URL

## Architecture

```
Browser Dashboard (Netlify)
           ↓ HTTPS
    Secure Tunnel
    (ngrok/Cloudflare)
           ↓
Local Agent Server
   (localhost:3000)
           ↓
  ┌─────┬─────┬────┐
  ↓     ↓     ↓    ↓
Cursor Claude npm git
 CLI   CLI   node
```
