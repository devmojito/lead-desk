# Lead Desk — Incident Analysis

## 1. Late-night leads missing from the next morning digest

**How the issue was found:**  
Reviewed the digest scheduling logic and `digestWindow()` implementation in `server/lib/digest.js`. Added a test for the previous IST calendar day's boundaries and verified it under UTC timezone settings.

**Root cause:**  
The digest calculated the previous IST calendar date but constructed the start boundary using a timezone-less date string. This caused the boundary to depend on the server's local timezone.

**Fix implemented:**  
Constructed the start boundary explicitly using the `+05:30` IST offset. The end boundary already uses the explicit IST offset.

**Verification:**  
Added `test/digest.test.js` to verify the previous IST calendar day's UTC boundaries, including execution under `TZ=UTC`.

## 2. Dashboard's today's counter sometimes resets to zero

**How the issue was found:**  
Inspected the dashboard statistics endpoint and found that the counter was maintained in process memory.

**Root cause:**  
The `leadsToday` counter was stored in a local JavaScript variable. Multiple AWS Lambda instances do not share process memory, and instances can be restarted or frozen. Consequently, the counter was not reliable.

**Fix implemented:**  
Removed the in-memory counter and changed `/api/stats` to calculate today's lead count directly from the database using UTC timestamps corresponding to the current IST calendar day.

**Verification:**  
Added a test covering leads inside the current IST day and records immediately outside its boundaries.

## 3. Leads list becomes slow with a few hundred leads

**How the issue was found:**  
Inspected the `/api/leads` endpoint and identified separate database queries being executed for each lead.

**Root cause:**  
The endpoint first fetched all leads and then executed additional queries to retrieve each lead's owner name and notes count. This created an N+1 query problem. The relevant columns also lacked indexes.

**Fix implemented:**  
Replaced the per-lead queries with a single SQL query using `LEFT JOIN` operations and an aggregated notes-count subquery. Added migration `005_add_lead_list_indexes.sql` with indexes on `(team, created_at)` and `notes(lead_id)`.

**Verification:**  
Existing lead-list and access-control tests pass. Added migration checks to verify that the indexes are created successfully.

## 4. Sales manager can see Accounts team leads

**How the issue was found:**  
Reviewed the `leadScope()` access-control logic and tested manager access across teams.

**Root cause:**  
The original implementation allowed every manager to access all leads by returning an unrestricted SQL condition.

**Fix implemented:**  
Changed manager access to filter leads by the manager's own team. Admin users retain access to all teams. Applied the same scope to individual lead retrieval and note creation.

**Verification:**  
Added regression tests verifying that managers cannot list, retrieve, or add notes to leads belonging to another team.

## 5. Existing notes become empty after the latest migration

**How the issue was found:**  
Inspected migrations `002_notes.sql` and `003_notes_content.sql`.

**Root cause:**  
Migration `003_notes_content.sql` added the `content` column but used `WHERE content IS NOT NULL` in its backfill statement. Existing rows had NULL values in the newly added column, so their original note bodies were not copied.

**Fix implemented:**  
Added migration `004_backfill_notes_content.sql`:

`UPDATE notes SET content = body WHERE content IS NULL;`

The existing migration was left unchanged to avoid modifying an already-applied migration.

**Verification:**  
Added a migration regression test simulating a database where migrations 001–003 have already been applied and verifying that migration 004 restores the existing note content.

## 6. Repeated form submissions create duplicate leads and thank-you emails

**How the issue was found:**  
Reviewed the public `POST /api/leads` endpoint and found that it accepted `submission_id` but did not enforce uniqueness. The thank-you email was also sent before inserting the lead.

**Root cause:**  
There was no database-level uniqueness constraint on `submission_id`, and repeated requests independently created leads and emails.

**Fix implemented:**  
Added migration `006_unique_submission_id.sql`, which creates a partial unique index on non-NULL submission IDs. Updated the API to insert the lead first and send the thank-you email only after a successful insert. If a duplicate submission is detected, the API returns the existing lead ID without sending another email.

The frontend already generates a UUID for each new enquiry, reuses it when a request fails, and generates a new UUID after successful submission.

**Verification:**  
Added a concurrent duplicate-submission test using `Promise.all()`. It verifies that only one lead and one thank-you email are created and that both responses return the same lead ID.

**Known limitation:**  
Submission IDs are maintained in React component state. A page refresh generates a new ID, so refresh-persistent idempotency is not implemented. Also, email delivery failure after lead insertion requires a separate retry mechanism; a transactional outbox would be a stronger production solution.
