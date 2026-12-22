# Lead Desk — Incident Investigation & Resolution

## 1. Late-night leads missing from the daily digest

**How identified:** Reviewed the digest date-window calculation and the stored lead timestamp format. Added a regression test that runs under a UTC server timezone.

**Root cause:** The digest start boundary was constructed without an explicit timezone. The server interpreted it using its local timezone, while the database stores timestamps in UTC. This caused early-morning IST leads to fall outside the selected window.

**Fix:** Explicitly applied the IST offset (`+05:30`) to both the start and end boundaries.

**Verification:** Added `test/digest.test.js`, which verifies the previous IST calendar day is covered correctly when the server runs in UTC.

## 2. Leads Today counter resetting unexpectedly

**How identified:** Reviewed the `/api/stats` endpoint and the production deployment architecture.

**Root cause:** The counter was stored in application memory. Production runs multiple Lambda instances, each with separate memory, so a new instance could report zero.

**Fix:** Removed the in-memory counter and calculate the current IST day's lead count directly from the database using UTC timestamp boundaries.

**Verification:** Added `test/stats.test.js` to verify that leads within the current IST day are counted and leads outside that day are excluded.

## 3. Slow lead list with hundreds of records

**How identified:** Reviewed the `/api/leads` endpoint and found repeated database queries for lead owners and note counts.

**Root cause:** The endpoint used an N+1 query pattern, issuing additional queries for individual leads.

**Fix:** Replaced the repeated lookups with a combined SQL query using LEFT JOINs and a grouped note-count subquery. Added indexes for lead creation dates, team/owner filtering, and note lookup.

**Verification:** Added `test/lead-list-indexes.test.js` to verify the indexes and the returned owner names and note counts.

## 4. Sales manager accessing Accounts team leads

**How identified:** Reviewed the lead visibility logic and added a regression test for a sales manager requesting the lead list.

**Root cause:** The `leadScope` function gave managers the same unrestricted visibility as administrators.

**Fix:** Separated administrator and manager permissions. Administrators can access all leads, while managers can access leads belonging to their own team. Member-level restrictions remain in place.

**Verification:** Added a test in `test/leads.test.js` confirming that a sales manager only receives sales team leads.

## 5. Existing lead notes appearing empty after migration

**How identified:** Reviewed the database migration history and added a test that simulates an existing database with migrations 001–003 already applied.

**Root cause:** Migration 003 added the `content` column but used `WHERE content IS NOT NULL` in its backfill statement. Newly added values were NULL, so existing note bodies were not copied.

**Fix:** Added migration 005 to restore existing note content from `body` wherever `content` is NULL. The already-applied migration 003 was left unchanged.

**Verification:** Added `test/notes-migration.test.js` to confirm existing note content is restored after the new migration runs.

## 6. Duplicate leads and thank-you messages

**How identified:** Reviewed the enquiry form submission ID, backend lead creation route, and mailer. Added a concurrent-request regression test using the same submission ID.

**Root cause:** The backend sent the thank-you message before inserting the lead and did not enforce submission idempotency. Concurrent requests could therefore create duplicate leads and send duplicate messages.

**Fix:** Added migration 006 with a `lead_submissions` table that tracks processed submission IDs. The backend uses an immediate database transaction to check and register each submission atomically. Duplicate requests return the existing lead ID without sending another thank-you message.

**Verification:** Added `test/duplicate-submission.test.js`, which sends two simultaneous requests with the same submission ID and verifies that only one lead and one thank-you message are created.

---

## Test Summary

Command:

`npm test`

Latest verification:

- Total tests: 12
- Passed: 12
- Failed: 0

All six reported issues have corresponding fixes and regression-test coverage.
