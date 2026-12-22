# Lead Desk - Incident Report

This document records the investigation, root cause, fix, and verification for each of the six reported problems in Lead Desk (`1.4.0`), plus baseline vs. post-fix measurements and out-of-scope observations.

All baseline reproductions were executed on commit `5f0bd3d` after `npm install` and `npm run seed` (5 users, 400 leads, 399 notes). Migrations `001`–`003` were left untouched per `README.md`.

---

## Summary: Before vs. After

| # | Problem | Before (`5f0bd3d`) | After |
|---|---|---|---|
| 1 | Late-night leads missing from morning summary | Under `TZ=UTC`, `digestWindow` started at `00:00Z` (`05:30 IST`), dropping `00:00`–`05:29:59.999 IST` (count `1` instead of `2` in repro) | Explicit `+05:30` start and half-open `[start, nextStart)` query include the full IST day regardless of server `TZ` (count `2` of `2`) |
| 2 | `Leads today` counter drops to zero | In-memory variable per process; instance B returned `0` after instance A created a lead, and rollover did not happen on `GET /api/stats` or in IST | Computed directly from `leads` table using IST day window; instance A & B both return `1`, rolls over at `00:00 IST` without a new `POST`, seeded DB shows `9` instead of `0` |
| 3 | Leads list takes several seconds | `GET /api/leads` executed `669` SQL queries for 400 seeded leads (`~6.7 s` at 10 ms/query) with no indexes on `leads(created_at)` or `notes(lead_id)` | Single `LEFT JOIN` query (`2` SQL queries total incl. auth, `~20 ms` at 10 ms/query) backed by covering indexes |
| 4 | Sales manager sees Accounts leads | `leadScope` gave managers `1 = 1` (Ravi saw `134` accounts leads; Meera saw `266` sales leads); `/api/leads/:id` and `/api/leads/:id/notes` had no scope check (`200`/`201` cross-team) | Managers restricted to `leads.team = ?` (Ravi: `266` sales / `0` accounts; Meera: `134` accounts / `0` sales); detail and note routes enforce `leadScope` (`404` out of scope) |
| 5 | Notes show up empty after migration | `003_notes_content.sql` ran `WHERE content IS NOT NULL`, leaving all pre-migration notes `NULL`; `seed.js` also inserted only `body` (`399/399` seeded notes had `content = NULL`, API returned `text: null`) | New migration `004_backfill_notes_content.sql` backfills `WHERE content IS NULL` (`399/399` populated), and `seed.js` now dual-writes `body` and `content` |
| 6 | Duplicate thank-you emails & leads | No unique index on `submission_id`, `mailer.send()` ran before `INSERT`, and `EnquiryForm` had no submit guard (3 requests created `3` leads and `3` emails) | Partial unique index (`005_unique_submission_id.sql`), atomic `INSERT ... ON CONFLICT DO NOTHING` before `mailer.send()`, and in-flight submit guard in `EnquiryForm.jsx` (`1` lead, `1` email, statuses `[201, 200, 200]`) |

---

## 1. Late-night leads missing from the morning summary

- **How it was found:** Reading `server/lib/digest.js` and `README.md` (`Production` notes). Line 8 constructed `start` without a timezone offset right next to line 9, which explicitly included `+05:30`. Reproduced by calling `digestWindow()` and `POST /api/internal/digest` with `TZ=UTC` for `now = 2026-12-22T03:30:00.000Z` (`2026-12-22 09:00 IST`).
  - Baseline `TZ=UTC`: `start = 2026-12-21T00:00:00.000Z` (`05:30 IST`), `end = 2026-12-21T18:29:59.999Z` (`23:59:59.999 IST`). A lead created at `2026-12-21 01:00 IST` (`2026-12-20T19:30:00.000Z`) was dropped; only `Morning 06:00 IST` was returned.
  - Baseline `TZ=Asia/Kolkata`: `start = 2026-12-20T18:30:00.000Z` (`00:00 IST`), masking the bug on laptops in India.
- **Root cause:** `new Date(\`${ymd}T00:00:00\`)` without an offset is parsed in the runtime's local timezone. `digest.js` and `README.md` assumed AWS Lambda in `ap-south-1` (Mumbai) uses IST, whereas AWS Lambda defaults to UTC regardless of region. Consequently, every lead arriving between `00:00:00.000` and `05:29:59.999 IST` (`18:30:00.000Z`–`23:59:59.999Z` of the prior UTC day) was excluded. (Because `end` already carried `+05:30`, evening leads like `23:00 IST` were already included under UTC.)
- **Fix:**
  - Updated `server/lib/digest.js` to add `istDayWindow(now)`, which parses `start` explicitly with `+05:30` (`${ymd}T00:00:00.000+05:30`) and computes `nextStart` (`start + 24h`) and `end` (`nextStart - 1ms`).
  - `digestWindow(now)` delegates to `istDayWindow(new Date(now.getTime() - DAY_MS))`.
  - `runDigest()` queries the half-open interval `created_at >= start AND created_at < nextStart` so boundaries are exact even if timestamps have sub-millisecond precision.
- **Tests:** `test/regressions.test.js` — `digest includes full yesterday IST window even when server runs in UTC` runs in a subprocess with `TZ=UTC` and verifies `digestWindow()` plus boundary leads at `23:59:59.999 IST` the day before (excluded), `00:00 IST` / `02:15 IST` / `05:29:59.999 IST` / `05:30 IST` / `23:59:59.999 IST` yesterday (included), and `00:00 IST` today (excluded). Failed before the fix (`2026-12-21T00:00:00.000Z !== 2026-12-20T18:30:00.000Z`), passes after.

---

## 2. "Leads today" counter sometimes drops back to zero

- **How it was found:** Reading `server/app.js` lines 12–14, 53–57, and 62–64 alongside `README.md`'s note that Lambda runs multiple concurrent instances that freeze and shut down when idle, and `Dashboard.jsx` polling `/api/stats` every 10 seconds. Reproduced by mounting two `createApp({ db })` instances against the same database and advancing the clock past IST midnight under `TZ=UTC`.
  - Baseline: after posting 1 lead to instance A, instance A returned `{ leadsToday: 1 }`, instance B returned `{ leadsToday: 0 }`, and advancing to the next day without a new `POST` still left instance A returning `{ leadsToday: 1 }`.
- **Root cause:** Three issues in the counter implementation:
  1. `leadsToday` and `counterDay` lived in per-process memory inside `createApp()`. Every cold start reset the counter to `0`, and concurrent instances only saw requests routed to them.
  2. Day rollover was checked only inside `POST /api/leads`, never inside `GET /api/stats`, leaving yesterday's count stale until a new lead arrived.
  3. `clock().toDateString()` used the server's local timezone (UTC on Lambda) instead of IST, rolling over at `05:30 IST` instead of `00:00 IST`.
- **Fix:**
  - Removed `leadsToday` and `counterDay` closure state from `server/app.js`.
  - Updated `GET /api/stats` to query `SELECT COUNT(*) AS count FROM leads WHERE created_at >= ? AND created_at < ?` using `istDayWindow(clock())` from `server/lib/digest.js`.
  - Updated `POST /api/leads` to pass `clock().toISOString()` for `created_at` so writes stay consistent with the injected `clock` (identical ISO 8601 UTC `.mmmZ` format in production).
  - Added `idx_leads_created_at` in `server/migrations/006_indexes.sql`; `EXPLAIN QUERY PLAN` confirms `SEARCH leads USING COVERING INDEX idx_leads_created_at (created_at>? AND created_at<?)`.
- **Tests:** `test/regressions.test.js`:
  - `leadsToday stays consistent across multiple app instances sharing one database` (failed before, passes after).
  - `leadsToday rolls over at IST midnight even without new POST requests` run with `TZ=UTC` (failed before, passes after).

---

## 3. Leads list takes several seconds to load

- **How it was found:** Reading `GET /api/leads` in `server/app.js` lines 66–79 and `server/migrations/001_init.sql` / `002_notes.sql`, combined with the ~10 ms query round trip noted in `README.md`. Measured query count against the seeded 400-lead database by wrapping `db.prepare`.
  - Baseline: `669` SQL queries for an admin request (`1` auth + `1` leads list + `267` owner lookups + `400` note count queries), or ~`6,690 ms` at 10 ms per round trip (up to `801` queries if every lead has an owner). `sqlite_master` showed zero custom indexes.
- **Root cause:** A classic `1 + 2N` (N+1) query loop inside `leads.map(...)`, compounded by missing indexes on `notes(lead_id)` and `leads(created_at)`.
- **Fix:**
  - Replaced the per-row loop in `GET /api/leads` (`server/app.js`) with a single SQL query using `LEFT JOIN users ON users.id = leads.owner_id` and a `LEFT JOIN` aggregated subquery (`SELECT lead_id, COUNT(*) AS notes_count FROM notes GROUP BY lead_id`) with `COALESCE(..., 0) AS notes_count`. This preserves the exact response shape and avoids row multiplication.
  - Added `server/migrations/006_indexes.sql` creating `idx_leads_created_at`, `idx_leads_team_owner`, and `idx_notes_lead_id`.
  - Post-fix measurement on the same 400-lead database: `2` SQL queries total (`1` auth + `1` list, ~`20 ms` at 10 ms/query). `EXPLAIN QUERY PLAN` confirms `SCAN notes USING COVERING INDEX idx_notes_lead_id` and `SCAN leads USING INDEX idx_leads_created_at` (no temp B-tree sort).
- **Tests:** `test/regressions.test.js` — `GET /api/leads executes a constant number of SQL queries regardless of lead count` inserts 120 leads with mixed owners and 0–2 notes each, asserts `queries <= 2`, and checks `owner_name` and `notes_count` accuracy. Failed before (`182` queries), passes after.

---

## 4. Sales manager can see Accounts team leads

- **How it was found:** Reading `server/lib/access.js` and auditing every route in `server/app.js` that queries `leads`. Reproduced against the seeded database and an in-memory DB.
  - Baseline:
    - `GET /api/leads` as Ravi Menon (`manager`, `sales`) returned `400` leads including `134` `accounts` leads.
    - `GET /api/leads` as Meera Shah (`manager`, `accounts`) returned `400` leads including `266` `sales` leads.
    - `GET /api/leads/1` (accounts lead) as Ravi (`manager`, `sales`) and Kabir (`member`, `sales`) both returned `200`.
    - `POST /api/leads/1/notes` as Ravi returned `201`, allowing cross-team note injection.
- **Root cause:**
  1. `leadScope()` in `server/lib/access.js` grouped `manager` with `admin`, returning `{ where: '1 = 1', params: [] }`, contradicting the documented rule (managers see only their own team).
  2. `GET /api/leads/:id` and `POST /api/leads/:id/notes` in `server/app.js` fetched leads solely by `WHERE id = ?` without applying `leadScope(req.user)` (object-level authorization bypass / IDOR).
- **Fix:**
  - Updated `leadScope()` in `server/lib/access.js` to explicitly handle `'admin'` (`1 = 1`), `'manager'` (`leads.team = ?`), and `'member'` (`leads.team = ? AND (leads.owner_id = ? OR leads.owner_id IS NULL)`), failing closed (`1 = 0`) for any unrecognized role.
  - Enforced `leadScope(req.user)` on both `GET /api/leads/:id` and `POST /api/leads/:id/notes` using `WHERE leads.id = ? AND (${scope.where})`, returning `404` when a lead does not exist or is out of scope (avoiding existence disclosure across teams).
- **Tests:** `test/regressions.test.js` — `managers and members can only access leads allowed by their role and team` tests the full role/team/ownership matrix across `GET /api/leads`, `GET /api/leads/:id`, and `POST /api/leads/:id/notes`. Failed before (`[1, 2, 3, 4]` returned for sales manager), passes after.

---

## 5. Notes show up empty after the latest migration

- **How it was found:** Reading `server/migrations/002_notes.sql`, `003_notes_content.sql`, `server/seed.js`, and `GET /api/leads/:id` in `server/app.js`. Reproduced both by querying the seeded database and by running `001`–`002`, inserting a legacy note, and running `003`.
  - Baseline seeded DB: `399` notes, `399` with `body`, `0` with `content`. `GET /api/leads/2` returned `{ text: null }`.
  - Baseline `001 -> 002 -> insert -> 003`: note 1 had `body = 'Legacy note before migration 003'`, `content = null`.
- **Root cause:**
  1. `server/migrations/003_notes_content.sql` line 4 ran `UPDATE notes SET content = body WHERE content IS NOT NULL;`. Because `ALTER TABLE notes ADD COLUMN content TEXT;` initializes every existing row to `NULL`, zero rows matched.
  2. `server/seed.js` line 35 still inserted only `(lead_id, author_id, body, created_at)` after running migrations, leaving every newly seeded note with `content = NULL`, even though `POST /api/leads/:id/notes` already dual-writes `body` and `content`.
- **Fix:**
  - Left `server/migrations/003_notes_content.sql` untouched (already applied in production).
  - Added `server/migrations/004_backfill_notes_content.sql`:
    ```sql
    UPDATE notes SET content = body WHERE content IS NULL;
    ```
    This is idempotent and leaves any newer rows with non-null `content` intact.
  - Updated `server/seed.js` to insert both `body` and `content`.
  - Kept `GET /api/leads/:id` reading `notes.content AS text` (rather than masking an un-backfilled column with `COALESCE`).
- **Tests:** `test/regressions.test.js`:
  - `migrations backfill notes.content from body without overwriting existing content` replays `001`–`003` with a pre-`003` legacy note and a post-`003` note whose `content` differs from `body`, then applies current migrations and verifies both values via `GET /api/leads/1` (failed with `null`, passes after).
  - `seed script populates notes.content as well as notes.body` runs `server/seed.js` against a temp DB and asserts all seeded notes have both columns populated (failed with `0 !== 399`, passes after).

---

## 6. Duplicate thank-you emails and duplicate leads

- **How it was found:** Reading `server/migrations/001_init.sql`, `POST /api/leads` in `server/app.js`, and `web/src/EnquiryForm.jsx`. Reproduced by firing two concurrent and one sequential `POST /api/leads` with the same `submission_id`.
  - Baseline: returned `[201, 201, 201]`, created `3` leads (`ids: [1, 2, 3]`), and wrote `3` emails to `outbox`.
- **Root cause:**
  1. `leads.submission_id` had no `UNIQUE` constraint or index, and `POST /api/leads` never deduplicated on it.
  2. `await mailer.send(...)` ran *before* the DB `INSERT`, creating an async race window where concurrent requests (including across Lambda instances) would both send mail even if a pre-check query were added.
  3. `EnquiryForm.jsx` already reused a single `submissionId` until success, but never disabled the `Send` button or blocked re-entry while a request was in flight.
- **Fix:**
  - Added `server/migrations/005_unique_submission_id.sql` creating a partial unique index `idx_leads_submission_id ON leads(submission_id) WHERE submission_id IS NOT NULL` (multiple `NULL` values remain allowed).
    - *Production rollout note:* If the production database already contains duplicate non-null `submission_id` rows from this bug, deduplicate them before running migration `005`, otherwise `CREATE UNIQUE INDEX` will fail and roll back.
  - Updated `POST /api/leads` in `server/app.js` to:
    - Reject non-string `submission_id` values with `400`, and normalize blank/whitespace strings to `null` so unrelated submissions never collide.
    - Claim the lead atomically *before* sending mail via `INSERT ... ON CONFLICT(submission_id) WHERE submission_id IS NOT NULL DO NOTHING`.
    - On conflict (`result.changes === 0`), skip `mailer.send`, look up the existing lead `id`, and return `200 { id, duplicate: true }`.
    - Trim `email` passed to `mailer.send()` so it matches the stored address.
    - *Trade-off noted:* If `mailer.send()` fails after the insert commits, the lead is safely preserved and retries will not duplicate it, though the welcome email would need a retry/outbox flag (e.g., `welcome_sent_at`) to be retried automatically.
  - Updated `web/src/EnquiryForm.jsx` with a `submitting` state and `useRef` guard to ignore rapid double-taps and disable the `Send` button while submitting.
- **Tests:** `test/regressions.test.js`:
  - `duplicate submission_id (concurrent and sequential) creates one lead and sends one email` (failed with `[201, 201, 201]`, passes with `[200, 200, 201]`, `1` lead, `1` trimmed email in `outbox`).
  - `leads without submission_id or with blank submission_id are still created separately` confirms omitted, empty, and whitespace-only values are not treated as duplicates.

---

## Verification

- **Automated tests (`npm test`):** `13/13` passing (`4` original + `9` new regression tests covering all 6 issues, including subprocess `TZ=UTC` checks, shared-DB multi-instance checks, migration replay from `001`–`003`, query counting, and concurrent duplicate submissions).
- **Frontend build (`npm run build`):** Built cleanly with Vite (`dist/` updated, 34 modules transformed).
- **Upgrade verification (`npm run migrate` on seeded `data/lead-desk.db`):** Applied `004_backfill_notes_content.sql`, `005_unique_submission_id.sql`, and `006_indexes.sql` cleanly; verified `399/399` notes populated, all 4 new indexes present, covering index usage in `EXPLAIN QUERY PLAN`, `2` SQL queries for 400 leads, team scoping on list/detail endpoints, `leadsToday` derived from DB, IST digest window under `TZ=UTC`, and cross-instance idempotent submission.
- **Untouched migrations:** `git diff 5f0bd3d -- server/migrations/001_init.sql server/migrations/002_notes.sql server/migrations/003_notes_content.sql` is empty.

---

## Out-of-Scope Observations

Kept out of these commits to stay minimal and avoid altering existing app behavior:

- `POST /api/internal/digest` has no authentication (currently invoked directly by `Dashboard.jsx`).
- `x-user-id` header trust is intentional for this demo app per `README.md`.
- Non-string `name`, `email`, or `message` values in `POST /api/leads` can throw a `TypeError` on `.trim()` / `.includes()` instead of returning `400`.
- `POST /api/internal/digest` does not prevent duplicate summary emails if invoked twice on the same day.
- `GET /api/leads` has no pagination (fine for a few hundred leads; worth adding if volume grows much larger).
- `README.md` line 74 states that AWS Lambda in `ap-south-1` has an IST server clock, which is inaccurate (Lambda defaults to UTC).
