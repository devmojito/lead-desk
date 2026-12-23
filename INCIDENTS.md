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





