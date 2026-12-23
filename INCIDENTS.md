# Incident 1: Late-night leads missing from the next morning's digest

## Investigation

I checked `server/lib/digest.js` to understand how the daily digest was fetching leads from the database.

The requirement was to include all leads created during the previous day (IST) in the next morning's digest.

## Root Cause

I found two issues:

- The start date was calculated without specifying the timezone, so it could depend on the server's local timezone.
- The query used an inclusive end time, which could cause problems with timestamps containing milliseconds.

## Fix

I updated `digestWindow()` to calculate the previous day's date range using IST.

I also updated the SQL query to use:

```sql
created_at >= start AND created_at < end
```

Now:
- Start time is midnight of the previous day (IST).
- End time is midnight of the current day (IST).
- Leads created before midnight are included.
- Leads created at exactly midnight of the next day are excluded.

## Regression Test

I added a test in `test/incidents.test.js` to check this issue.

The test creates two leads:

1. One lead at 11:59:59.999 PM IST.
2. Another lead at exactly 12:00 AM IST on the next day.

Then it checks that the digest includes the first lead but does not include the second one.

This confirms that late-night leads are now included correctly in the next morning's digest.





# Incident 2: Leads today counter sometimes drops back to zero

## Investigation

I checked `server/app.js` to understand how the `/api/stats` API calculates the number of leads received today.

I also checked the production details in `README.md` and found that the application runs on AWS Lambda, where multiple instances can handle requests.

## Root Cause

I found that the daily lead count was stored in a JavaScript variable inside the Express application:

```js
let leadsToday = 0;
let counterDay = clock().toDateString();
```

This worked fine when running the application locally with a single server instance.

However, in production, AWS Lambda can run multiple instances of the application. Each instance has its own memory, so the counter is not shared between them.

Whenever a new instance starts, the counter gets initialized to zero. Because of this, the `/api/stats` API could return different lead counts depending on which instance handled the request.

## Fix

I removed the in-memory counter and its related increment and reset logic.

Now, the `/api/stats` API gets the lead count directly from the SQLite database instead of storing it in a JavaScript variable.

I also updated the date calculation to use India Standard Time (IST).

The API calculates the start and end of the current day in IST and uses the following SQL query:

```sql
SELECT COUNT(*) AS count
FROM leads
WHERE created_at >= ?
  AND created_at < ?
```

This makes sure that:
- Leads created from midnight onwards are counted.
- Leads created before the next midnight are included.
- Leads created at midnight on the next day are not counted in today's total.

Now SQLite acts as the main source for the lead count, so all application instances get the same result.

## Regression Test

I added a regression test in `test/leads.test.js` to check this issue.

The test performs the following steps:

1. Creates a shared in-memory SQLite database and starts the first Express application instance.
2. Creates a few leads using the first instance.
3. Sets their `created_at` timestamps to known times within the current IST day.
4. Starts a second Express application instance using the same database.
5. Calls `/api/stats` from both instances and checks whether they return the same lead count.

Before the fix, the first instance had the correct count, but the second instance started with zero because its in-memory counter was new.

After the fix, both instances get the count directly from SQLite and return the same expected result.

This confirms that the daily lead count now works correctly even when multiple application instances are running.