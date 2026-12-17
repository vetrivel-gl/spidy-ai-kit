# GitHub Multi-Account Support

The dashboard now supports using GitHub when you have multiple accounts configured with `gh` CLI.

## Current Status

✅ **Connected Accounts**: Shows which accounts are active and working
❌ **Broken Accounts**: Shows invalid/expired tokens (can be cleaned up)
🔄 **Account Switching**: Switch between accounts directly in the dashboard

## Viewing Your GitHub Accounts

**All your GitHub accounts are automatically detected:**

```bash
# See all configured accounts in terminal
gh auth status
```

Example output:

```
✓ Logged in to github.com as your-username (keyring)
  - Active account: true

✗ Logged in to github.com as test-user-broken (keyring)
  - Active account: false
  - The token in keyring is invalid.
```

## Dashboard Account Display

When you have multiple accounts, the **Connections** page shows:

| Account             | Status                 | Action           |
| ------------------- | ---------------------- | ---------------- |
| ✅ your-username    | Connected (Active)     | Currently in use |
| ❌ test-user-broken | Broken (Invalid token) | Switch or remove |

## Switching Accounts

### Option 1: Dashboard UI (Coming Soon)

When multiple accounts are detected, a dropdown will appear on the Connections page:

```
GitHub Accounts:
  ✅ your-username (active) ← using this one
  ❌ test-user-broken       ← broken

[Switch Account ▼]
```

### Option 2: Terminal (Works Now)

Switch accounts in the terminal:

```bash
gh auth switch --user your-username
# or
gh auth switch --user test-user-broken
```

The dashboard will automatically detect the new active account.

## Removing Broken Accounts

If an account has an invalid/expired token:

```bash
# Remove the broken account
gh auth logout -h github.com -u test-user-broken

# Re-verify
gh auth status
```

## Implementation Status

**Currently Available:**

- ✅ Dashboard detects multiple accounts
- ✅ Shows which account is active
- ✅ Shows which accounts are broken
- ✅ Works with account switching (via terminal)

**Coming Soon:**

- 🔄 Account selector dropdown in UI
- 🔄 "Switch Account" button
- 🔄 Re-authenticate broken accounts in UI
- 🔄 Account preferences/defaults

## Technical Details

The dashboard uses these gh commands:

```bash
# Get status of all accounts
gh auth status

# Switch active account
gh auth switch --hostname github.com --user USERNAME

# Log out an account
gh auth logout -h github.com -u USERNAME

# Log in with token
gh auth login --with-token < token.txt
```

## Troubleshooting

**Q: Dashboard shows "Not connected" but gh says I'm logged in**

- Check if you have broken accounts: `gh auth status`
- Broken accounts return exit code 1 even if you have valid accounts
- Solution: Remove broken accounts or they'll be ignored automatically

**Q: I want to use a different account**

- Use: `gh auth switch --user USERNAME`
- Dashboard will auto-detect the change on next refresh

**Q: Dashboard not showing my accounts**

- Run: `gh auth status` in terminal
- If it shows "Logged in", wait for dashboard update (UI feature coming soon)
- Current workaround: Use `gh auth switch` to change accounts

**Q: How do I add a new account?**

```bash
gh auth login
# or for existing account
gh auth login --web
```

## Future Enhancements

The multi-account selector will eventually show:

```
┌─────────────────────────────┐
│ GitHub Accounts             │
├─────────────────────────────┤
│ ✅ your-username (Active)   │  ← Currently selected
│ ❌ test-user-broken (Broken)    │  ← Fix or remove
│                             │
│ [Switch Account] [Refresh]  │
└─────────────────────────────┘
```

Features:

- One-click account switching
- Status indicator (✅ valid, ❌ broken, 🔄 syncing)
- Quick re-auth for broken accounts
- Remove accounts directly
- Save preferred account per repo

## Related Documentation

- [GitHub Integration](./github-setup.md)
- [Connections/Integrations](./integrations.md)
