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



# Incident 3: Leads list takes several seconds to load

## Investigation

I checked `server/app.js` and looked into how the GET `/api/leads` API fetches the leads list.

I found that the API was first fetching all leads and then running separate database queries for each lead to get the owner's name and the number of notes.

I also checked the production details in `README.md` and found that each database query takes around 10 ms because the hosted SQLite database requires a network request.

## Root Cause

The main issue was an N+1 query problem.

For every lead, the API was running additional queries:

- One query to get the owner's name (if the lead had an owner).
- Another query to get the total number of notes.

So, if there were hundreds of leads, the API had to execute hundreds of extra database queries.

Since every query takes some time in production, this made the leads list slow to load and sometimes took several seconds.

## Fix

I updated the SQL query to fetch the lead details, owner names, and notes count together instead of running separate queries for every lead.

I used `LEFT JOIN` and an aggregated subquery to achieve this.

The updated query now:

- Gets the owner's name using `LEFT JOIN`.
- Calculates the total notes for each lead using `GROUP BY lead_id`.
- Uses `COALESCE` to return `0` when a lead has no notes.
- Keeps the existing access rules and newest-first sorting.

I also added a new migration file named `004_lead_list_indexes.sql` to create indexes for lead creation dates, team-based listing, and note lookups.

Now the API can fetch all the required lead information using a single database query instead of making multiple queries for every lead.

## Regression Test

I added a regression test in `test/leads.test.js` to make sure the issue is fixed.

The test performs the following steps:

1. Creates an in-memory SQLite database.
2. Creates an admin user and four leads.
3. Adds different numbers of notes to each lead.
4. Tracks how many database queries are executed.
5. Calls the leads API through Express.
6. Checks that the owner names and notes counts are correct.
7. Checks that only two database queries are executed: one to get the current user and one to fetch the complete leads list.

Before the fix, the API executed extra queries for individual leads, so the query-count test would fail.

After the fix, the API returns all the required information using only two database queries.

This confirms that the N+1 query issue has been fixed and the leads list no longer needs to execute hundreds of unnecessary queries.



# Incident 4: Sales manager can see leads belonging to the Accounts team

## Investigation

I checked `server/lib/access.js` to understand how the application decides which leads a user can access based on their role and team.

I found that the `leadScope()` function is responsible for applying these access restrictions.

I also checked the lead details and add-note APIs in `server/app.js` to make sure that the same access rules were followed everywhere.

## Root Cause

I found that the access logic was treating both admins and managers as users who could access all leads.

```js
if (user.role === 'admin' || user.role === 'manager') {
  return { where: '1 = 1', params: [] };
}
```

Because of this condition, a Sales manager could also see leads belonging to the Accounts team.

I also found another issue in the individual lead details and add-note APIs. These APIs were fetching leads using only their IDs without checking whether the lead belonged to the user's team.

This meant that even if a lead was hidden from the main list, a user could still access it by directly requesting its ID.

## Fix

I updated the `leadScope()` function in `server/lib/access.js` to apply the correct access rules.

The updated rules are:

- Admins can access leads from all teams.
- Managers can access only leads belonging to their own team.
- Members can access leads from their own team only when they are assigned to them or when they are unassigned, following the existing assignment rules.

I also applied the same access checks to these APIs:

- `GET /api/leads/:id`
- `POST /api/leads/:id/notes`

Now, if a user tries to access a lead outside their allowed team, the API returns `404 Lead not found`.

This ensures that users cannot access another team's leads just by knowing or requesting the lead ID.

## Regression Test

I added a regression test in `test/leads.test.js` to check that team-based access is working correctly.

The test creates:

1. An admin user.
2. A Sales manager.
3. An Accounts manager.
4. A Sales lead.
5. An Accounts lead.

Then it checks the following:

- The Sales manager can see only Sales leads.
- The Accounts manager can see only Accounts leads.
- The Sales manager cannot access an Accounts lead using its ID.
- The Sales manager cannot add notes to an Accounts lead.
- Trying to add an unauthorized note does not change the database.
- The admin can still access leads from both teams.
- The Sales manager can still access leads belonging to their own team.

Before the fix, managers could access leads from other teams because the team restrictions were not properly applied.

After the fix, the API checks the user's role and team before allowing access.

This confirms that team-based access restrictions are now working correctly for both the leads list and individual lead operations.





# Incident 5: Notes appear empty after the database migration

## Investigation

I inspected the database migrations, especially
`002_notes.sql` and `003_notes_content.sql`.

I found that the original notes table stored note text
in the `body` column.

In migration `003_notes_content.sql`, a new `content`
column was added to store the note content.

I also checked the database migration runner in
`server/db.js` to understand how previously applied
migrations are handled.

## Root Cause

The problem was in the UPDATE statement inside
`003_notes_content.sql`.

The original query was:

```sql
UPDATE notes
SET content = body
WHERE content IS NOT NULL;
```

When SQLite adds a new nullable column using
`ALTER TABLE`, existing records receive NULL values
in that column.

Therefore, the condition `content IS NOT NULL`
excluded all existing notes from the update.

As a result, the existing note text remained in
the `body` column while the new `content` column
was left empty.

## Fix

I did not modify `003_notes_content.sql` because
this migration had already been applied in production.

Instead, I created a new migration:

`005_backfill_note_content.sql`

The migration uses:

```sql
UPDATE notes
SET content = body
WHERE content IS NULL OR content = '';
```

This restores existing note content without
overwriting content that is already populated.

I also updated the lead details API to read from
the new `content` column with a fallback to the
original `body` column.

Finally, I updated the add-note API to save new
notes into both columns so that the existing
application remains compatible with both fields.

## Regression Test

I updated the Incident 5 regression test in
`test/leads.test.js`.

The test simulates a production database where
migrations 001 to 004 have already been applied.

It creates existing notes with:

1. NULL content.
2. Empty content.
3. Already populated content.

Then it runs the pending migration and verifies:

- NULL content is restored from body.
- Empty content is restored from body.
- Existing populated content is preserved.
- Original body values remain unchanged.
- Running migrations again does not modify the data.

Before the fix, the migration failed to populate
the content column.

After the fix, the regression test confirms that
existing note content is restored correctly.

This ensures that applying the new migration
does not result in existing customer notes
being lost from the new content field.




# Incident 6: Duplicate leads and duplicate thank-you messages

## Investigation

I inspected the enquiry form in `web/src/EnquiryForm.jsx`,
the lead creation API in `server/app.js`, and the database
schema in `server/migrations/001_init.sql`.

I found that the frontend already generates a unique
submission ID using `crypto.randomUUID()`.

It also sends this ID with every enquiry form submission.

However, the database only stored the submission ID.
It did not enforce uniqueness.

I also checked the production notes in README.md.

The application runs on multiple AWS Lambda instances,
and mobile users sometimes tap the Send button more than
once when their internet connection is slow.

This helped identify a concurrency issue.

## Root Cause

The database had a `submission_id` column, but there was
no unique constraint or unique index on that column.

When a customer submitted the same enquiry twice,
both requests could reach the API.

Since there was no database-level protection, both
requests could insert a new lead.

Each successful request could also send a thank-you
message.

A duplicate check implemented only in JavaScript would
not solve the problem because multiple Lambda instances
can process requests simultaneously.

## Fix

I created a new database migration:

`006_unique_lead_submission_id.sql`

The migration creates a unique partial index on
`leads.submission_id`.

This ensures that the same non-empty submission ID
cannot be inserted more than once.

I also added the missing POST `/api/leads` endpoint
to `server/app.js`.

The API now:

1. Validates the enquiry form fields.
2. Requires a submission ID.
3. Inserts the lead into the database.
4. If the submission ID already exists, returns the
   existing lead instead of creating another one.
5. Sends the thank-you message only after a successful
   new lead insertion.

The database unique index provides protection even
when multiple application instances receive the same
submission simultaneously.

## Regression Test

I added a regression test in `test/leads.test.js`.

The test sends two requests simultaneously using
the same submission ID.

It verifies that:

- The first request creates a lead.
- The second request returns the existing lead.
- Both responses contain the same lead ID.
- Only one lead exists in the database.
- Only one thank-you message is written to the outbox.

Before the fix, duplicate requests could create
multiple leads and thank-you messages.

After the fix, the database prevents duplicate
submissions and the API sends the thank-you message
only for the request that successfully creates
the lead.

This confirms that duplicate enquiry submissions
are handled safely, including concurrent requests.
