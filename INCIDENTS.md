# Incident Reports

## Issue 2: Leads today counter intermittently shows zero

### How I found it
I inspected the `/api/stats` endpoint and found that the dashboard count was maintained in an in-memory variable. I also checked the deployment notes, which mention that multiple API instances can run concurrently and idle instances may be frozen or shut down.

### Root cause
The `leadsToday` counter was stored in process memory and initialized to zero whenever an API instance started. Each instance maintained its own independent counter, and restarting an instance caused its count to be lost. This made the dashboard count unreliable across multiple instances and restarts.

### Fix
Removed the in-memory counter and changed `/api/stats` to calculate the count directly from the SQLite database using `COUNT(*)`. The query filters leads by the current calendar day in IST and excludes future timestamps.

### Tests
- Added a test verifying that leads already stored in the database are included in the dashboard count.
- Added a test verifying that only leads created within the current IST day are counted.
- Verified that the full test suite passes using `npm test`.

## Issue #1: Daily digest uses incorrect IST day boundaries

### How I found it
I inspected the daily digest implementation in `server/lib/digest.js` and checked how its date boundaries were calculated.

I reproduced the timezone issue by running the tests with the server timezone set to UTC.

The digest window test showed that the start boundary was incorrect: it used UTC midnight instead of midnight in IST.

### Root cause
The digest used:

`new Date(`${ymd}T00:00:00`)`

This constructor interprets the date using the server's local timezone. Since the production runtime can use UTC, the digest window started 5 hours and 30 minutes later than the intended IST midnight.

As a result, leads from the beginning of the IST calendar day could be excluded from the digest.

### Fix
Changed the start boundary to explicitly use the IST offset:

`new Date(`${ymd}T00:00:00+05:30`)`

This ensures the digest window uses the correct IST boundaries regardless of the server's timezone.

### Tests added
- `digest window uses IST boundaries even when server timezone is UTC`
- `digest includes leads across the full IST day`

The tests verify both the beginning and end of the IST day, including the leads present in the generated email digest.

## Issue #5: Existing notes appear empty after database migration

### How I found it
I inspected the notes-related migrations and the API endpoint that retrieves notes for a lead.

Migration `002_notes.sql` originally stored note text in the `body` column. Migration `003_notes_content.sql` introduced a new `content` column, while the API started reading note text from that column.

I created a regression test that simulated an existing database containing a note stored in `body`, then applied migrations 003 and 004. The test failed after migration 003 because the existing note's `content` value was `NULL`.

### Root cause
Migration `003_notes_content.sql` contained:

`UPDATE notes SET content = body WHERE content IS NOT NULL;`

Newly added `content` values are `NULL` for existing records. Therefore, the condition matched no existing notes, and their original text was never copied into the new column.

### Fix
Added a new migration, `004_backfill_note_content.sql`, instead of modifying migration 003, since migration 003 had already been applied in production.

The new migration runs:

`UPDATE notes SET content = body WHERE content IS NULL;`

This copies the original note text into `content` for existing records without overwriting notes that already have content.

### Tests
- Added `notes migration preserves existing note content`, which creates a legacy note using the original schema, applies migrations 003 and 004, and verifies that the original text is preserved.
- Verified that the complete test suite passes using `npm test` with the server timezone set to UTC.

## Issue #4: Sales managers can access leads from other teams

### How I found it
I inspected the `leadScope` helper and the API routes responsible for listing leads, retrieving lead details, and adding notes.

I found that the leads listing route used `leadScope`, but the lead detail and note creation routes queried leads directly by ID without applying the same access restrictions.

### Root cause
The `leadScope` helper treated both admins and managers as unrestricted users by returning `1 = 1` for both roles.

Additionally, the lead detail and note creation endpoints did not enforce the user's lead access scope.

As a result, managers could see leads from other teams and could also access them directly by ID.

### Fix
Updated `leadScope` so that:
- Admins can access all leads.
- Managers can access all leads belonging to their own team.
- Members retain their existing team and assignment-based restrictions.

Applied the same access scope to the lead detail and note creation endpoints to prevent unauthorized access through direct API requests.

### Tests
- Added `manager can only list leads from their own team`.
- Added `manager cannot access a lead from another team by ID`.
- Added `manager cannot add notes to a lead from another team`.
- Verified that the complete test suite passes using `npm test` with the server timezone set to UTC (13 tests passed).

## Issue #3: Leads list takes several seconds to load

### How I found it
I inspected the `GET /api/leads` endpoint in `server/app.js` and traced how it builds the response for each lead.

The endpoint first fetched all leads, then executed separate database queries inside a loop to retrieve each lead's owner name and note count.

I also checked the deployment notes, which mention that each query to the hosted SQLite service requires a network round trip of approximately 10 ms.

### Root cause
The endpoint used an N+1 query pattern.

For a list of 400 leads, it could execute:
- 1 query to fetch all leads.
- Up to 400 queries to retrieve owner names.
- 400 queries to count notes.

This resulted in up to 801 database queries for a single list request. Since each query requires a network round trip in the hosted environment, the repeated queries significantly increased response time.

### Fix
Replaced the per-lead database queries with a single SQL query using a `LEFT JOIN` to retrieve owner names and a correlated subquery to calculate note counts.

The endpoint now fetches the leads and their associated response fields in one database query while preserving the existing response structure and including leads without an assigned owner.

### Tests
- Added `leads list includes owner names and note counts` to verify that the optimized endpoint returns the correct owner name and note count.
- Existing lead listing and team-access tests continue to pass.
- Verified that the complete test suite passes using `npm test` with the server timezone set to UTC (14 tests passed).

## Issue #6: Duplicate enquiry submissions create multiple leads and emails

### How I found it
I inspected the enquiry form in `web/src/EnquiryForm.jsx` and the `POST /api/leads` endpoint in `server/app.js`.

The frontend already generated a unique `submission_id` for each form submission and reused it when the same submission was retried. However, the backend did not use this ID to prevent duplicate submissions.

I reproduced the issue by sending two concurrent requests with the same `submission_id`. Both requests created a lead and a thank-you email.

### Root cause
Although the `leads` table had a `submission_id` column, it did not have a unique constraint or index on that column.

The API treated every request as a new enquiry without checking whether that submission ID had already been processed. Consequently, concurrent retries could create duplicate leads and send duplicate thank-you emails.

### Fix
Added migration `005_unique_submission_id.sql`.

The migration preserves existing leads and their notes, clears the submission IDs from later duplicate records, and creates a partial unique index on `submission_id`. This allows multiple `NULL` values while preventing duplicate non-null submission IDs.

Updated the `POST /api/leads` endpoint to use an atomic `INSERT ... ON CONFLICT DO NOTHING` operation.

If a submission ID already exists, the API returns the existing lead ID without creating another lead or sending another thank-you email. The email is sent only when a new lead is successfully inserted.

### Tests
- Added `duplicate enquiry submissions create only one lead and one thank-you email` to verify that concurrent requests with the same submission ID create only one lead and one email.
- Added `submission ID migration preserves existing leads and prevents duplicates` to verify that the migration preserves existing leads and notes while preventing future duplicate submission IDs.
- Verified that the complete test suite passes using `npm test` with the server timezone set to UTC (16 tests passed).