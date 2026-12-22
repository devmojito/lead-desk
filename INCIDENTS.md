# Lead Desk Incident Reports & Root Cause Analysis

This document records the investigation, root cause, code changes, and test verification for all six reported incidents in the **Lead Desk** application.

---

## Incident 1: Late-Night Leads Missing From Daily Summary

### Reported Problem
"Leads that come in late at night are missing from the next morning's summary."

### Investigation
Inspected `server/lib/digest.js`, `digestWindow()`, database timestamp storage, and timezone calculations.
- Leads are stored in SQLite with ISO-8601 UTC timestamps (`strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`).
- `digestWindow()` computes yesterday's IST date string (`ymd`) and constructs `start` and `end` boundary objects.
- `start` was constructed as `new Date('${ymd}T00:00:00')` without an explicit timezone offset (`+05:30`). On a server running in UTC (or when converting `start` to ISO format via `.toISOString()`), `00:00:00 UTC` evaluates to **05:30 AM IST**.
- Conversely, `end` was constructed as `new Date('${ymd}T23:59:59.999+05:30')` with `+05:30`, which evaluates to **18:29:59.999 UTC** (11:59:59 PM IST).

### Root Cause
Because `start` was parsed as `00:00:00 UTC` (05:30 AM IST), the query `WHERE created_at >= start AND created_at <= end` filtered out all leads created between **00:00:00 IST and 05:29:59 AM IST** (in UTC: `18:30:00Z` to `23:59:59Z` on the previous UTC day).

### Affected Files
- `server/lib/digest.js`
- `test/leads.test.js`

### Regression Test
- Test: `BUG 1: daily digest includes leads created late at night (01:00 AM IST)` in `test/leads.test.js`.
- Inserted a lead created at `2025-05-13T19:30:00.000Z` (01:00 AM IST on May 14).
- Executed `runDigest()` for 9:00 AM IST on May 15.
- Failed before fix (returned `count: 0`), passed after fix (returned `count: 1`).

### Implemented Fix
Updated `digestWindow()` in `server/lib/digest.js` to convert `now` to IST first (`now.getTime() + IST_OFFSET_MS`), subtract 1 day to get yesterday's IST date, and parse both `start` and `end` with explicit `+05:30` timezone offsets:
```javascript
const istDate = new Date(now.getTime() + IST_OFFSET_MS);
istDate.setUTCDate(istDate.getUTCDate() - 1);
const ymd = istDate.toISOString().slice(0, 10);
const start = new Date(`${ymd}T00:00:00.000+05:30`);
const end = new Date(`${ymd}T23:59:59.999+05:30`);
```

### Verification
Ran regression test suite. The test passed consistently across both UTC and IST environment configurations.

### Additional Notes
Ensures full 24-hour coverage for yesterday in IST regardless of server timezone settings.

---

## Incident 2: Leads Today Counter Resets to Zero

### Reported Problem
"The Leads today counter sometimes drops back to zero on the live site. It works fine on the developer's laptop."

### Investigation
Inspected `server/app.js` and `web/src/Dashboard.jsx`.
- In `app.js`, `leadsToday` was maintained as an in-memory variable (`let leadsToday = 0;`) inside `createApp()`.
- According to `README.md`, the production environment runs on AWS Lambda in `ap-south-1`.
- AWS Lambda auto-scales stateless container instances up and down, freezing or terminating idle process instances.
- On a single developer laptop, a single Node process persists state in memory. On AWS Lambda, requests are routed across multiple instances, each having `leadsToday = 0` on cold start/restart.

### Root Cause
Storing volatile aggregate metrics (`leadsToday`) in process memory rather than querying the persistent database.

### Affected Files
- `server/app.js`
- `test/leads.test.js`

### Regression Test
- Test: `BUG 2: leads today counter persists across server restarts / fresh app instances` in `test/leads.test.js`.
- Created a lead on an initial app instance, then instantiated a fresh `createApp` instance sharing the same database and queried `GET /api/stats`.
- Failed before fix (`leadsToday: 0`), passed after fix (`leadsToday: 1`).

### Implemented Fix
Removed in-memory `leadsToday` state variables. Modified `GET /api/stats` handler in `server/app.js` to calculate today's start boundary in IST and query SQLite dynamically:
```javascript
app.get('/api/stats', (req, res) => {
  const now = clock();
  const istDate = new Date(now.getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);
  const startOfToday = new Date(`${istDate}T00:00:00.000+05:30`).toISOString();
  const { count } = db
    .prepare('SELECT COUNT(*) AS count FROM leads WHERE created_at >= ?')
    .get(startOfToday);
  res.json({ leadsToday: count });
});
```

### Verification
Verified persistence across multiple app process instantiations.

### Additional Notes
Ensures stateless reliability across horizontal scaling in serverless environments.

---

## Incident 3: Leads List Loads Slowly

### Reported Problem
"The leads list takes several seconds to load now that we have a few hundred leads."

### Investigation
Inspected `app.get('/api/leads')` in `server/app.js`.
- The handler fetched leads using `SELECT * FROM leads ...`.
- For every lead returned, the code ran `leads.map()` and executed two individual queries:
  1. `SELECT name FROM users WHERE id = ?`
  2. `SELECT COUNT(*) AS count FROM notes WHERE lead_id = ?`
- For $N$ leads, this executed $2N + 1$ database queries (N+1 query problem).
- With 10ms per-query network latency in hosted SQLite, 300 leads triggered 601 roundtrips ($\approx 6$ seconds).

### Root Cause
N+1 query pattern in Express route handler combined with missing database indexes on foreign keys and sorting columns.

### Affected Files
- `server/app.js`
- `server/migrations/005_indexes.sql`
- `test/leads.test.js`

### Regression Test
- Test: `BUG 3: leads list loads without N+1 query overhead (1 query instead of 2N+1)` in `test/leads.test.js`.
- Inserted 50 leads with notes and tracked total `db.prepare` calls during `GET /api/leads`.
- Failed before fix (executed 102 queries), passed after fix (executed $\le 2$ queries).

### Implemented Fix
1. Refactored `GET /api/leads` in `server/app.js` to use a single `LEFT JOIN` query:
```javascript
SELECT leads.*, users.name AS owner_name, COALESCE(n.notes_count, 0) AS notes_count
FROM leads
LEFT JOIN users ON users.id = leads.owner_id
LEFT JOIN (
  SELECT lead_id, COUNT(*) AS notes_count FROM notes GROUP BY lead_id
) n ON n.lead_id = leads.id
WHERE ${scope.where}
ORDER BY leads.created_at DESC
```
2. Created database migration `server/migrations/005_indexes.sql` adding indexes on `leads(created_at)`, `leads(owner_id)`, and `notes(lead_id)`.

### Verification
Query overhead reduced from $102$ database queries down to $1$ single query for 50 leads. Response time dropped from seconds to milliseconds.

### Additional Notes
No structural API changes; response format remains identical.

---

## Incident 4: Unauthorized Access to Accounts Team Leads

### Reported Problem
"A sales manager says she can see leads that belong to the Accounts team."

### Investigation
Inspected `server/lib/access.js` and `server/app.js`.
- In `access.js`, `leadScope()` returned `{ where: '1 = 1', params: [] }` for any user with `role === 'manager'`, granting managers unrestricted access across all teams.
- In `app.js`, `GET /api/leads/:id` and `POST /api/leads/:id/notes` fetched/modified leads by ID without checking `leadScope`.

### Root Cause
Flawed role scoping in `leadScope()` for managers and lack of backend authorization checks on single-lead detail and note routes.

### Affected Files
- `server/lib/access.js`
- `server/app.js`
- `test/leads.test.js`

### Regression Test
- Test: `BUG 4: sales manager cannot access accounts team leads in list or by ID` in `test/leads.test.js`.
- Created a Sales Manager (team: 'sales') and Accounts Manager (team: 'accounts'), inserted an Accounts lead.
- Attempted `GET /api/leads` and `GET /api/leads/:id` as Sales Manager.
- Failed before fix (Sales manager saw Accounts lead), passed after fix (Accounts lead excluded from list and returned 404 on direct ID fetch).

### Implemented Fix
1. Fixed `leadScope()` in `server/lib/access.js`:
```javascript
export function leadScope(user) {
  if (user.role === 'admin') return { where: '1 = 1', params: [] };
  if (user.role === 'manager') return { where: 'leads.team = ?', params: [user.team] };
  return {
    where: 'leads.team = ? AND (leads.owner_id = ? OR leads.owner_id IS NULL)',
    params: [user.team, user.id],
  };
}
```
2. Enforced `leadScope` in `GET /api/leads/:id` and `POST /api/leads/:id/notes`:
```javascript
const scope = leadScope(req.user);
const lead = db.prepare(`SELECT * FROM leads WHERE id = ? AND (${scope.where})`).get(Number(req.params.id), ...scope.params);
if (!lead) return res.status(404).json({ error: 'Lead not found' });
```

### Verification
Verified both team list filtering and direct ID access control across admin, manager, and member roles.

### Additional Notes
Backend security is fully enforced regardless of frontend request source.

---

## Incident 5: Notes Disappear After Database Migration

### Reported Problem
"After the latest database migration, the notes on every lead show up empty."

### Investigation
Inspected `server/migrations/002_notes.sql` and `server/migrations/003_notes_content.sql`.
- Migration 002 stored note text in `body`.
- Migration 003 ran:
  `ALTER TABLE notes ADD COLUMN content TEXT;`
  `UPDATE notes SET content = body WHERE content IS NOT NULL;`
- When `content` column was added, it was initialized as `NULL` for existing rows.
- Therefore, `WHERE content IS NOT NULL` evaluated to FALSE for all existing rows, failing to copy `body` into `content`.
- `GET /api/leads/:id` selected `notes.content AS text`, which returned `NULL` for pre-existing notes.

### Root Cause
Flawed migration logic (`WHERE content IS NOT NULL`) in `003_notes_content.sql`. Because migrations `001-003` are already applied in production, `003` could not be modified directly.

### Affected Files
- `server/migrations/004_fix_notes_content.sql`
- `server/app.js`
- `test/leads.test.js`

### Regression Test
- Test: `BUG 5: pre-migration notes are preserved and accessible in lead detail` in `test/leads.test.js`.
- Inserted a note with `body` set and `content = NULL` (simulating state post-migration 003).
- Queried `GET /api/leads/:id`.
- Failed before fix (returned `text: null`), passed after fix (returned text correctly).

### Implemented Fix
1. Created new migration `server/migrations/004_fix_notes_content.sql`:
```sql
UPDATE notes SET content = body WHERE content IS NULL OR content = '';
```
2. Updated `app.js` to select `COALESCE(notes.content, notes.body) AS text`.

### Verification
Pre-existing notes are fully restored and visible in lead detail views.

### Additional Notes
Preserves full backward compatibility without data loss.

---

## Incident 6: Duplicate Leads and Thank-You Messages

### Reported Problem
"Some people get our thank-you message twice, and their lead shows up twice in the list."

### Investigation
Inspected `web/src/EnquiryForm.jsx` and `app.post('/api/leads')` in `server/app.js`.
- Mobile users on slow connections double-tap "Send".
- `EnquiryForm.jsx` generates a `submission_id` UUID per form session.
- `app.post('/api/leads')` sent thank-you email and inserted a lead record without checking if `submission_id` already existed.

### Root Cause
Lack of idempotency check on `submission_id` in `POST /api/leads`.

### Affected Files
- `server/app.js`
- `server/migrations/006_unique_submission_id.sql`
- `test/leads.test.js`

### Regression Test
- Test: `BUG 6: duplicate submission_id does not create duplicate lead or email` in `test/leads.test.js`.
- Sent two consecutive `POST /api/leads` requests with the same `submission_id`.
- Failed before fix (inserted 2 leads and sent 2 emails), passed after fix (1 lead inserted, 1 email sent, second call returned existing ID).

### Implemented Fix
1. Added idempotency check in `app.post('/api/leads')`:
```javascript
if (submission_id) {
  const existing = db.prepare('SELECT id FROM leads WHERE submission_id = ?').get(submission_id);
  if (existing) {
    return res.status(200).json({ id: existing.id });
  }
}
```
2. Created migration `server/migrations/006_unique_submission_id.sql` adding a partial unique index:
```sql
CREATE UNIQUE INDEX IF NOT EXISTS idx_leads_submission_id ON leads(submission_id) WHERE submission_id IS NOT NULL;
```

### Verification
Duplicate submissions gracefully return the original lead ID without duplicate emails or DB rows.

### Additional Notes
Supports non-duplicate submission retries safely.
