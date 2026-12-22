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