# Lead Desk incidents

All fixes have regression tests in `test/incidents.test.js`. Run them with `npm test`.

## 1. Late-night leads missing from the morning summary

**How I found it:** I traced the digest query in `server/lib/digest.js`. Both ends of the day window are built from the date string `ymd`, but in different ways:

```js
const start = new Date(`${ymd}T00:00:00`);              // server local timezone
const end = new Date(`${ymd}T23:59:59.999+05:30`);      // explicitly IST
```

**Cause:** `start` is parsed in whatever timezone the Node process happens to use. On a UTC runtime (AWS Lambda defaults to UTC, regardless of region), `start` becomes 00:00 UTC = 05:30 IST, so leads arriving between 00:00 and 05:30 IST fall outside the window. A developer laptop set to IST hides the bug because local time equals IST there.

**Fix:** Added `server/lib/time.js` with `istDayWindow()`, which computes both `start` and `end` with the explicit `+05:30` offset. `digestWindow()` now uses yesterday's IST day from that helper.

**Test:** `daily digest includes leads from just after midnight IST` runs `runDigest` in a child process with `TZ=UTC` and checks that a lead at 00:30 IST and one at 23:30 IST are both included.

## 2. "Leads today" drops to zero on the live site

**How I found it:** In `server/app.js`, `leadsToday` was a module-scoped `let` counter held in memory inside each API process. The POST handler incremented it; `/api/stats` just returned it.

**Cause:** Production runs several API copies (Lambda instances) with requests routed to any copy, and idle copies are frozen or replaced. A request that hits a fresh copy sees `0`, and each copy has its own count. On a single developer server there is one copy, so it looked correct. The counter also only reset when a new lead arrived, never on a stats read.

**Fix:** Removed the in-memory counter. `/api/stats` now counts rows in `leads` for today's IST window (`istDayWindow(clock())`), so every instance sees the same database-backed answer and the day rollover is automatic. New leads also store `created_at` from the injected app clock, keeping the count consistent with the clock used by tests and the digest.

**Test:** `leads today counter is shared across API instances and resets on IST day change` starts two API instances against the same database, posts a lead through one, reads `/api/stats` from the other, then advances the IST clock past midnight and checks the count is `0`.

## 3. Lead list takes several seconds with a few hundred leads

**How I found it:** `GET /api/leads` fetched all leads, then looped over them and ran two more queries per lead: one for the owner's name and one for the notes count (`SELECT COUNT(*) FROM notes WHERE lead_id = ?`). That is an N+1 query pattern; 400 leads meant ~800 extra database round trips, and each hosted SQLite query is about 10 ms over the network.

**Cause:** Per-row lookups inside the request loop.

**Fix:** Replaced the loop with one SQL query that `LEFT JOIN`s `users` for `owner_name` and `LEFT JOIN`s/aggregates `notes` for `notes_count`, grouped by `leads.id`. `leadScope` filtering is unchanged and still applied in the same query.

**Test:** `lead list avoids one database query per lead` creates 30 leads with notes, wraps `db.prepare` to count calls, and asserts the list request uses at most 2 queries (one for authentication, one for the list) while returning correct owners, note counts and ordering. Before the fix it used over 60.

## 4. Sales manager can see Accounts leads

**How I found it:** The rules in `server/lib/access.js` say managers see every lead **in their team**, but `leadScope()` returned `{ where: '1 = 1' }` for both `admin` and `manager`.

**Cause:** Managers were given the admin "all leads" scope.

**Fix:** Only admins get `1 = 1`; managers now get `leads.team = ?` with their team. I also applied `leadScope` to `GET /api/leads/:id` and the add-note endpoint, which previously looked up any lead by id with no team/ownership check, so a manager could bypass the list filter by opening a lead directly. Unauthorized lead ids return `404` to avoid leaking that they exist.

**Test:** `a sales manager only sees sales leads` verifies the sales manager's list only contains the sales lead, direct access to the accounts lead returns `404`, and the admin still sees both.

## 5. Notes are empty after the latest migration

**How I found it:** Migration `003_notes_content.sql` adds a `content` column and then runs:

```sql
UPDATE notes SET content = body WHERE content IS NOT NULL;
```

Immediately after `ALTER TABLE ... ADD COLUMN content TEXT`, every existing row has `content = NULL`, so the `WHERE content IS NOT NULL` condition matches no rows. The detail endpoint reads `notes.content AS text`, so all pre-migration notes render empty.

**Cause:** Inverted condition in migration 003. Notes created after the migration worked because the API writes both `body` and `content`, hiding the issue for new leads.

**Fix:** Because `003` has already run in production, I did not edit it. Added `004_backfill_notes_content.sql`, which copies `body` into `content` for all rows where `content IS NULL`. Also updated `server/seed.js` to write both columns for freshly seeded notes, and made the detail query fall back with `COALESCE(notes.content, notes.body)` as a safety net.

**Test:** `migration 004 backfills note content from body` creates a database using only migrations `001`-`003`, inserts a note with only `body` (the production pre-fix state), runs the pending migrations, and checks that `GET /api/leads/:id` returns the note text.

## 6. Duplicate thank-you emails and duplicate leads

**How I found it:** The enquiry form already generates a `submission_id` UUID and sends it with the form, but the API ignored it apart from storing it. Every POST sent a thank-you email (which has a network delay) and then inserted a new lead. Mobile double taps or retries therefore sent two requests, both passed validation and both inserted/emailed. There was also no database uniqueness constraint on `submission_id`, so even an app-level check would race across API instances.

**Cause:** No idempotency enforcement for `submission_id`, and email sending happened before insert without any deduplication.

**Fix:**

- Added migration `005_unique_submission_id.sql`. It first normalizes blank submission ids to `NULL` (so distinct enquiries without a real id are never merged), then cleans up existing duplicates by moving their notes to the earliest lead with the same `submission_id` and deleting the extra lead rows, and finally creates a partial unique index on `leads(submission_id)` where it is not null.
- Updated `POST /api/leads` to check for an existing lead with the same `submission_id` and return its id without sending another email. It now inserts the lead **before** sending the email; if a concurrent request from another API instance hits the unique index first, the insert error is caught, the existing lead is looked up and returned, and the duplicate never sends an email. Only the instance that inserted the row sends the thank-you message.

**Test:** `double-submitting the same form sends one email and creates one lead` fires two concurrent POSTs with the same `submission_id`, then checks both responses return the same lead id, there is one row in `leads`, and one email in `outbox`.

## 7. 404, CSP, favicon, and form-accessibility issues in browser DevTools

**How I found it:** Opening `http://localhost:4000` showed `Cannot GET /` with a `404` and a `Content-Security-Policy: default-src 'none'` error on `/.well-known/appspecific/com.chrome.devtools.json`. Opening `http://localhost:5173` showed a `404` on `/favicon.ico` and 6 DevTools issues on the enquiry form.

**Cause:**

- Express only mounted `/api/*` routes, so browser requests to `/`, `/favicon.ico`, and Chrome DevTools' `.well-known` probe fell through to Express's default 404 handler (which sets `Content-Security-Policy: default-src 'none'`).
- The Vite app had no favicon and no middleware for `/favicon.ico` or the DevTools probe.
- The form controls in `EnquiryForm.jsx`, `LeadDetail.jsx`, and `App.jsx` were missing explicit `<label for>`/`id`/`name`/`autocomplete` attributes.

**Fix:**

- Updated `server/app.js` to return `204` on `/.well-known/appspecific/com.chrome.devtools.json`, serve `favicon.svg` (or `204`) on `/favicon.ico`, return JSON `404` for unknown `/api/*` routes, and serve the built `dist/` frontend (or a minimal HTML/JSON API status page when `dist/` is absent).
- Added `web/public/favicon.svg`, linked it in `web/index.html`, and added a small Vite dev middleware in `vite.config.js` so `/favicon.ico` and the DevTools probe return `204` during development. Also enabled `emptyOutDir: true` to clear the Vite build warning.
- Refreshed the UI (`App.jsx`, `Dashboard.jsx`, `LeadList.jsx`, `LeadDetail.jsx`, `EnquiryForm.jsx`, `styles.css`) with proper labels, `id`/`name`/`autocomplete` attributes, semantic `<search>` and `<fieldset>`/`<legend>` radio cards, `:user-invalid` validation, a responsive `@container` leads table with pagination, and a live KPI dashboard.

**Test:** `server serves root, favicon, and devtools probe without 404 or default-src none CSP` checks both the built-frontend and API-only modes for `200`/`204` responses without `default-src 'none'` CSP headers, and verifies unknown `/api/*` routes return JSON `404`.
