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