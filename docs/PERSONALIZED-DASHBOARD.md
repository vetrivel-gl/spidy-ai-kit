# Personalized Dashboard Feature

## Feature: "My Assigned PRs" Card

Add a profile-specific section to the Home page showing PRs assigned to the logged-in user.

## What Will Be Added

**New Card on Home Page:**

```
┌─────────────────────────────────────┐
│ 👤 My Assigned PRs                  │
├─────────────────────────────────────┤
│ your-username                       │
│                                     │
│ Assigned to me:        5            │
│ • 2 waiting for review              │
│ • 1 needs attention                 │
│ • 2 in progress                     │
│                                     │
│ [View All] [Quick Review]           │
└─────────────────────────────────────┘
```

## Implementation Details

### 1. User Detection

- Get logged-in user from:
  - `gh auth status` (current active account)
  - Or from saved GITHUB_TOKEN metadata
  - Falls back to config if set

### 2. PR Filtering

- Filter PRs where:
  - `assignee.login === currentUser`
  - From selected repo
  - Sort by: status (needs review first), then created date

### 3. Status Breakdown

- **Waiting for review**: Draft status = false, reviews.length === 0
- **Needs attention**: Has requested changes or critical findings
- **In progress**: Has approvals but not merged yet
- **Ready to merge**: All approvals, no changes requested

### 4. Quick Actions

```
[View All] → Open full Pull Requests page filtered by assignee
[Quick Review] → Open first unreviewed PR in review editor
[Refresh] → Fetch latest data
```

## UI Placement

**Current Home Layout:**

```
Top: Project/Repo Selector
Middle: Stats Cards (Open PRs, Merged, Waiting for review, etc)
Bottom: Needs attention, Recently reviewed
```

**New Layout:**

```
Top: Project/Repo Selector
     ↓
NEW: "My Assigned PRs" Card (prominent, full width)
     ↓
Middle: Stats Cards
Bottom: Needs attention, Recently reviewed
```

## Technical Changes Needed

### Backend (dashboard/server.mjs)

1. Add endpoint: `GET /api/my-prs`
   - Returns PRs assigned to current user
   - Filters by selected repo
   - Includes status breakdown

### Frontend (dashboard/public/app.js)

1. Add `fetchMyPRs()` function
2. Create `My Assigned PRs` card component
3. Display on home page load
4. Add refresh capability
5. Link to full PR list with filter

## Example Data Flow

```javascript
// User logs in with gh
// Dashboard detects: your-username

// Home page loads
// Fetches: /api/my-prs?repo=kc-api-testing&user=your-username

// Response:
{
  user: "your-username",
  total: 5,
  status: {
    waitingForReview: 2,
    needsAttention: 1,
    inProgress: 2,
    readyToMerge: 0
  },
  prs: [
    { number: 29, title: "Connect module", state: "open", ... },
    { number: 28, title: "Inactive test", state: "open", ... },
    ...
  ]
}

// Display in card
```

## Implementation Priority

**Phase 1 (MVP):**

- ✅ Show "My Assigned PRs" count
- ✅ List PRs assigned to user
- ✅ Group by status
- ✅ Link to full PR view

**Phase 2 (Enhancement):**

- 🔄 Quick actions (Review, Approve, Comment)
- 🔄 Notifications for new assignments
- 🔄 Keyboard shortcuts

**Phase 3 (Advanced):**

- 🔄 Personalized filtering (by label, priority)
- 🔄 Smart sorting (deadline, complexity)
- 🔄 Suggested reviews

## Related Features

- **GitHub Multi-Account**: Switch accounts and see different PRs
- **Notifications**: Alert when new PRs assigned
- **Custom Rules**: Filter PRs by org-specific labels

## Configuration

User can customize in settings:

```json
{
  "dashboard": {
    "personalizedHome": true,
    "myPRsPosition": "top",
    "myPRsShowCount": 5,
    "autoRefreshMyPRs": true,
    "refreshIntervalSeconds": 300
  }
}
```

## Testing

**Test Cases:**

1. ✅ Single assigned PR → Shows in card
2. ✅ Multiple assigned PRs → Groups by status
3. ✅ No assigned PRs → Shows "All caught up! 🎉"
4. ✅ Repo switch → Updates filtered list
5. ✅ Account switch → Shows different user's PRs
6. ✅ Refresh → Fetches latest data
7. ✅ Click actions → Opens correct view

## Success Criteria

- ✅ User sees their assigned PRs immediately on home page
- ✅ Easy to distinguish from other PR stats
- ✅ Quick navigation to review PRs
- ✅ Works with multi-account setup
- ✅ Responsive on mobile/small screens

---

## Implementation Status

**Current:** Feature documented
**Next:** Implement in dashboard/public/app.js and dashboard/server.mjs
**Testing:** Create test cases
**Launch:** Merge to production
