# Incidents

## Bug 4 — Sales Manager Can See Accounts Team Leads

### Symptoms

A Sales manager could see Accounts team leads. The same leak applied in the other direction: an Accounts manager could see Sales leads. Signed-in users could also open another team's lead by id and add notes to it, even when that lead did not appear in their list.

### Root cause

`server/lib/access.js` documents the intended manager rule as "every lead in their team", but `leadScope()` treated managers like admins:

```js
if (user.role === 'admin' || user.role === 'manager') return { where: '1 = 1', params: [] };
```

`GET /api/leads` used that unrestricted predicate, so Ravi (`manager`, `sales`) received every Sales and Accounts row.

`GET /api/leads/:id` and `POST /api/leads/:id/notes` only checked that the caller was signed in and that the lead id existed. They did not apply team or ownership rules. A user who knew or guessed a lead id could read that lead, including its notes, and insert a new note.

Member list filtering was already team- and owner-scoped. Direct id access still bypassed that list filter.

### Security impact

Lead records include name, email, phone, message, team, owner, and notes. Cross-team list access exposed Accounts enquiries to the Sales manager and Sales enquiries to the Accounts manager. Direct id access exposed the same records, and allowed note writes, to any signed-in user, including members who should only see their own or unassigned leads in their team.

The frontend did not cause this. `web/src/LeadList.jsx` renders whatever `/api/leads` returns, and `web/src/LeadDetail.jsx` loads `/api/leads/:id` with no extra filtering. Hiding rows in the UI would have left the APIs open.

### Backend fix

No schema change or migration was required.

`leadScope()` now keeps admin unrestricted, filters managers with `leads.team = ?`, and leaves the existing member condition unchanged. A shared `canAccessLead(user, lead)` helper applies the same rules:

- admin: every lead
- manager: every lead in their team, regardless of owner
- member: leads in their team that are assigned to them or unassigned

`GET /api/leads` still uses `leadScope()` and the Bug 3 joined query. `GET /api/leads/:id` and `POST /api/leads/:id/notes` load the lead, then return `404` when `canAccessLead()` is false. Unauthorized note attempts return before `INSERT`, so they create no `notes` rows.

Authentication, public lead submission, digest, and stats were not changed.

### Regression tests and results

Updated `expectedVisibleLeads()` so managers are team-scoped. Added coverage in `test/leads.test.js` for Asha, Ravi, Meera, Kabir, and Neha:

- `admin, manager, and member lead visibility stays the same` now expects Ravi to see only Sales leads
- `list access isolates Sales and Accounts leads for all five seeded roles`
- `direct lead IDs cannot bypass list authorization`
- `note access follows the same lead permissions and unauthorized attempts insert nothing`

Against the original implementation, `node --test test/leads.test.js` failed 4 of those authorization tests. After the fix:

`node --test test/leads.test.js`:

```
ℹ tests 13
ℹ pass 13
ℹ fail 0
```

Full suite `npm test`:

```
ℹ tests 38
ℹ pass 38
ℹ fail 0
```

`npm run build` succeeded:

```
✓ 34 modules transformed.
✓ built in 5.42s
```

A direct unauthorized `POST /api/leads/:id/notes` from Ravi to an Accounts lead returned `404` and left the notes table unchanged.

## Bug 3 — Leads List Slow With a Few Hundred Leads

### Symptoms

The leads list became slow once it contained a few hundred leads. Production uses hosted SQLite, and each query is a network round trip of about 10 ms. The frontend fetches `/api/leads` once and renders the returned rows, so the delay came from the backend.

### Exact root cause

`GET /api/leads` loaded the scoped leads in one query, then ran extra queries for every row:

- `SELECT name FROM users WHERE id = ?` for each lead with an `owner_id`
- `SELECT COUNT(*) FROM notes WHERE lead_id = ?` for every lead

That is an N+1 pattern. For `N` returned leads and `A` assigned owners, the request used `1` auth lookup + `1` list query + `A` owner lookups + `N` note counts.

### Why the N+1 pattern was expensive in production

Local SQLite can run those extra statements quickly. Hosted SQLite cannot: each statement costs about 10 ms of network time, and the handler ran them sequentially. A 200-lead list with every lead assigned needed about 402 queries, or roughly 4 seconds of round-trip wait, before the JSON response was sent.

There were also no secondary indexes on `leads` or `notes`. Each note-count query scanned `notes`. That added local work, but the production cost was dominated by the round-trip count.

### Optimization implemented

`GET /api/leads` now uses one SQL statement:

```sql
SELECT
  leads.*,
  users.name AS owner_name,
  COALESCE(note_counts.notes_count, 0) AS notes_count
FROM leads
LEFT JOIN users ON users.id = leads.owner_id
LEFT JOIN (
  SELECT lead_id, COUNT(*) AS notes_count
  FROM notes
  GROUP BY lead_id
) AS note_counts ON note_counts.lead_id = leads.id
WHERE <leadScope predicate>
ORDER BY leads.created_at DESC
```

`LEFT JOIN` keeps unassigned leads and returns `owner_name = null`. The grouped subquery plus `COALESCE` returns `notes_count = 0` when a lead has no notes. `leadScope()` filtering, `created_at DESC` ordering, and the existing JSON shape are unchanged. `web/src/LeadList.jsx` was not modified.

### Indexes added and justification

New forward migration `server/migrations/005_leads_list_indexes.sql`. Migrations `001`–`004` were not edited.

`EXPLAIN QUERY PLAN` was run on a 400-lead dataset.

- `idx_notes_lead_id ON notes(lead_id)`: the grouped count previously did `SCAN notes` and `USE TEMP B-TREE FOR GROUP BY`. With the index the plan is `SCAN notes USING COVERING INDEX idx_notes_lead_id`.
- `idx_leads_created_at ON leads(created_at)`: admin/manager lists are `ORDER BY created_at DESC`. With this index the plan is `SCAN leads USING INDEX idx_leads_created_at` and the temp sort disappears.
- `idx_leads_team_owner_created ON leads(team, owner_id, created_at)`: member lists filter by team and owner. With this index the plan is `SEARCH leads USING INDEX idx_leads_team_owner_created (team=?)` instead of scanning every lead. The member `OR owner_id IS NULL` predicate still needs a temp sort, so this index does not replace `idx_leads_created_at`.

Standalone `leads(team)` or `leads(owner_id)` indexes were not added. The composite already starts with `team`, and a separate `owner_id` index would not match the member predicate as well.

### Before/after query counts

Worst case, every returned lead has an owner. Counts include the auth lookup.

| Leads | Before | After | Approx. production wait before | Approx. after |
|---|---|---|---|---|
| 50 | 102 | 2 | ~1.02 s | ~20 ms |
| 100 | 202 | 2 | ~2.02 s | ~20 ms |
| 200 | 402 | 2 | ~4.02 s | ~20 ms |
| 300 | 602 | 2 | ~6.02 s | ~20 ms |

The after count is constant: one user lookup and one joined list query. The regression tests measured that constant count at 50, 100, and 200 leads.

### Regression tests and results

Added to `test/leads.test.js`:

- `empty leads list returns an empty array`
- `leads list returns owner names, note counts, original fields, and created_at DESC order`
- `admin, manager, and member lead visibility stays the same`
- `GET /api/leads query count stays constant for 50 leads`
- `GET /api/leads query count stays constant for 100 leads`
- `GET /api/leads query count stays constant for 200 leads`

The query-count tests wrap `db.prepare` during the real `GET /api/leads` request and compare the response with independently calculated owner names and note counts.

`node --test test/leads.test.js`:

```
ℹ tests 10
ℹ pass 10
ℹ fail 0
```

Full suite `npm test`:

```
ℹ tests 35
ℹ pass 35
ℹ fail 0
```

`npm run build` succeeded:

```
✓ 34 modules transformed.
✓ built in 950ms
```

## Bug 2 — Leads Today Counter Randomly Resets

### Reported problem

The dashboard's "Leads Today" counter sometimes resets to zero in production even though leads exist. Production runs multiple AWS Lambda instances in Mumbai. Idle instances can freeze or shut down. The database is persistent hosted SQLite, timestamps are stored in UTC, and the business timezone is Asia/Kolkata.

### Confirmed root cause

`createApp()` kept the daily count in process memory:

```js
let leadsToday = 0;
let counterDay = clock().toDateString();
```

`POST /api/leads` incremented that variable. `GET /api/stats` returned it. The counter was never read from the `leads` table.

`clock().toDateString()` also used the process local timezone, so a UTC Lambda would roll the in-memory day at UTC midnight rather than IST midnight.

### Why in-memory state fails in AWS Lambda

Each Lambda instance has its own memory. A lead submitted to instance A increments only A's counter. A later `/api/stats` request can land on instance B, which still has `leadsToday = 0`. When an idle instance freezes or is replaced, the new instance starts at zero even though the shared database still contains the day's leads.

### How the bug was reproduced

Regression tests started real Express apps against SQLite:

1. Two instances shared one temporary file-backed database. Two leads were posted through the first instance. The first instance could report a count, but the second instance returned `{ "leadsToday": 0 }`.
2. After the first instance was closed, a new instance opened the same database and again returned `{ "leadsToday": 0 }`.
3. Four leads were inserted with UTC timestamps around the current IST day. `/api/stats` still returned 0 because it ignored the table.

### Database-backed implementation

The in-memory counter and reset logic were removed. `GET /api/stats` now runs:

```sql
SELECT COUNT(*) AS leadsToday
FROM leads
WHERE created_at >= ? AND created_at < ?
```

The API response remains `{ leadsToday }`. `web/src/Dashboard.jsx` was left unchanged, including its 10-second polling.

### IST boundary handling

The current IST calendar date is taken with `Asia/Kolkata`. Start is that date at `00:00:00.000+05:30`, and end is the next IST midnight. Those instants are converted to UTC ISO strings before the SQL comparison. India does not observe DST, so the fixed `+05:30` offset is valid. The query does not use the process local timezone.

For `2026-12-22T03:30:00.000Z` (9:00 AM IST on 22 December):

- previous IST day `2026-12-21T18:29:59.999Z` is excluded
- IST midnight `2026-12-21T18:30:00.000Z` is included
- later the same IST day is included
- next IST midnight `2026-12-22T18:30:00.000Z` is excluded

### Regression tests

`test/stats.test.js` uses real application routes and SQLite records:

- `empty database reports leadsToday 0`
- `multiple submissions are reflected in leadsToday and the database`
- `two application instances sharing one database report the same leadsToday count`
- `a restarted application instance reports existing leads instead of zero`
- `leadsToday uses current IST day boundaries from UTC timestamps`
- `leadsToday stays correct under a UTC runtime`

### Actual before-fix and after-fix results

Before the fix, `node --test test/stats.test.js` produced:

```
✔ empty database reports leadsToday 0
✔ multiple submissions are reflected in leadsToday and the database
✖ two application instances sharing one database report the same leadsToday count
✖ a restarted application instance reports existing leads instead of zero
✖ leadsToday uses current IST day boundaries from UTC timestamps
✖ leadsToday stays correct under a UTC runtime
ℹ tests 6
ℹ pass 2
ℹ fail 4
```

Each failing assertion was:

```
+   leadsToday: 0
-   leadsToday: 2
```

After the fix, `node --test test/stats.test.js` passed 6/6.

Full suite `npm test` and `node --test`:

```
ℹ tests 29
ℹ pass 29
ℹ fail 0
```

`npm run build` succeeded:

```
✓ 34 modules transformed.
✓ built in 3.06s
```

## Bug 1 — Daily Digest Missing Late-Night Leads

### Reported issue

Leads submitted late at night sometimes do not appear in the next morning's daily digest. The scheduler calls `POST /api/internal/digest` at 9:00 AM IST, and the digest should summarize the previous Asia/Kolkata calendar day. Database timestamps are stored in UTC. Production runs on AWS Lambda in `ap-south-1`.

Example requirement: a lead submitted on 21 December at 11:45 PM IST must appear in the digest generated on 22 December at 9:00 AM IST.

### Root cause confirmed through investigation

`digestWindow()` selected yesterday's date with a UTC calculation, then built the start bound with:

```js
const start = new Date(`${ymd}T00:00:00`);
```

A date-time string without an offset is interpreted in the process local timezone. The end bound used `+05:30` and was therefore already an IST instant. The two bounds were inconsistent, and the start bound changed with the machine timezone.

The code comment assumed the Mumbai region meant local midnight was IST midnight. AWS Lambda uses UTC unless `TZ` is set, so production did not match that assumption.

This development machine is `Asia/Calcutta`, so the old start bound happened to be correct here. That is why the bug had to be reproduced under `TZ=UTC`.

### Exact problematic behavior

For a digest run at `2026-12-22T03:30:00.000Z` (9:00 AM IST on 22 December):

| Runtime | start | end |
|---|---|---|
| Asia/Kolkata | `2026-12-20T18:30:00.000Z` | `2026-12-21T18:29:59.999Z` |
| UTC | `2026-12-21T00:00:00.000Z` | `2026-12-21T18:29:59.999Z` |

On UTC, the window began at 05:30 IST on 21 December instead of 00:00 IST. Leads created from 00:00 IST through 05:29 IST were stored on the previous UTC evening and were excluded.

A probe with real database rows under `TZ=UTC` returned only `morning-ist` and `late-ist`. The `early-ist` lead at `2026-12-20T18:45:00.000Z` (21 December 00:15 IST) was missing. The same probe on the IST machine included all three leads from 21 December.

The 11:45 PM IST example (`2026-12-21T18:15:00.000Z`) was still inside the old UTC window, because the end bound was already IST-based. The confirmed production defect is the timezone-dependent start bound, which drops overnight IST leads after midnight.

### IST and UTC boundary explanation

The previous IST day for a 22 December 09:00 IST digest is 21 December 2026.

- Start: 21 December 00:00:00.000 IST = `2026-12-20T18:30:00.000Z`
- End: 22 December 00:00:00.000 IST = `2026-12-21T18:30:00.000Z`

The query should keep rows where `created_at >= start AND created_at < end`.

India Standard Time is UTC+05:30 all year and does not observe daylight saving time, so converting Asia/Kolkata midnights with a fixed `+05:30` offset is valid.

### Fix implemented

`server/lib/digest.js` now:

- Selects the previous calendar date in `Asia/Kolkata` with `Intl.DateTimeFormat`.
- Builds start and end as IST midnights using `+05:30`, then compares UTC ISO timestamps.
- Uses `created_at >= start AND created_at < end`.
- Leaves the digest API response, email subject, and body format unchanged.

The calculation no longer uses the process local timezone.

### Regression tests

`test/digest.test.js` inserts real lead rows and runs the digest in a child process. The child process is started with `TZ=UTC` so the tests reproduce the Lambda runtime even on an IST machine.

- `digest window uses the previous IST calendar day and UTC boundaries`
- `digest window is the same in UTC and IST runtimes`
- `late-night 11:45 PM IST lead is included in the next morning digest`
- `lead at 12:00 AM IST on the following day is excluded from the previous digest`
- `IST midnight lead at the start of the previous day is included under a UTC runtime`
- `digest includes every lead stored during the previous IST day`
- `empty digest reports the previous IST date and a zero count`
- `POST /api/internal/digest returns the previous IST date and lead count`

### Actual before/after test results

Before the fix, `node --test test/digest.test.js` produced:

```
✖ digest window uses the previous IST calendar day and UTC boundaries
✖ digest window is the same in UTC and IST runtimes
✔ late-night 11:45 PM IST lead is included in the next morning digest
✔ lead at 12:00 AM IST on the following day is excluded from the previous digest
✖ IST midnight lead at the start of the previous day is included under a UTC runtime
✖ digest includes every lead stored during the previous IST day
✔ empty digest reports the previous IST date and a zero count
✔ POST /api/internal/digest returns the previous IST date and lead count
ℹ tests 8
ℹ pass 4
ℹ fail 4
```

The UTC start-bound failure was:

```
+ '2026-12-21T00:00:00.000Z'
- '2026-12-20T18:30:00.000Z'
```

The overnight inclusion failure was:

```
0 !== 2
```

The multiple-lead failure was:

```
2 !== 3
```

After the fix, `node --test test/digest.test.js` passed 8/8.

Full suite `npm test` and `node --test`:

```
ℹ tests 22
ℹ pass 22
ℹ fail 0
```

`npm run build` succeeded:

```
✓ 34 modules transformed.
✓ built in 1.78s
```

## Bug 5 — Existing Lead Notes Disappear After Migration

### Reported issue

After the notes schema change shipped in migration `003_notes_content.sql`, existing lead notes no longer appear in the Lead Desk UI. The lead detail API reads `notes.content` and returns that value as `text`. For notes created before the migration, `content` is `NULL`, so the notes look empty even though the original text is still stored in `body`.

Production databases already have migrations `001`, `002`, and `003` recorded as applied.

### Root cause

Migration `003` adds `content` and then tries to copy the old note text with:

```sql
ALTER TABLE notes ADD COLUMN content TEXT;
UPDATE notes SET content = body WHERE content IS NOT NULL;
```

`ALTER TABLE ... ADD COLUMN content TEXT` leaves every existing row with `content = NULL`. The `UPDATE` only runs when `content IS NOT NULL`, so it matches no rows. Existing notes keep their `body` values, but `content` stays `NULL`.

The current application reads notes with `notes.content AS text` and writes new notes to both `body` and `content`. Newly created notes through the API still work. Notes that already existed when `003` ran were affected. A later inspection also found that `server/seed.js` still inserted notes with only `body`, so a freshly seeded database could show empty notes even after migration `004` had already run.

### Investigation process

1. Read the migration runner in `server/db.js`. It applies pending `*.sql` files in name order, records each filename in `schema_migrations`, and never re-runs a recorded file.
2. Read `001_init.sql`, `002_notes.sql`, and `003_notes_content.sql`. Confirmed that `002` stores note text in `body`, and `003` adds `content` with the inverted backfill condition.
3. Read `server/app.js`. Lead detail selects `notes.content AS text`. Note creation inserts both `body` and `content`.
4. Reproduced the failure with the existing runner and a temporary migration directory:
   - Applied `001` and `002`.
   - Inserted a user, a lead, and a note using the old `body` column.
   - Applied `003`.
   - Observed `body = 'Called the client, waiting on budget.'` and `content = null`.
   - Requested `GET /api/leads/1` and received `"text": null` for that note.
5. Wrote `test/notes-migration.test.js` to exercise the same migration path through `migrate()`.
6. Ran the regression tests before adding migration `004`. The `003` reproduction test passed, which confirmed the empty `content` values. The `004` tests failed because `004_fix_notes_content.sql` did not exist yet.

### Why migration 003 failed

SQLite initializes a newly added column to `NULL` unless a default is supplied. Immediately after `ALTER TABLE notes ADD COLUMN content TEXT`, every existing note has `content IS NULL`. The follow-up statement `UPDATE notes SET content = body WHERE content IS NOT NULL` therefore updates zero rows. The migration still succeeds and is recorded in `schema_migrations`, so the runner will not apply it again.

### Why migration 003 was not modified

The runner records applied files by name and skips them on later runs. Production has already applied `003`, so editing that file would not repair existing databases. The project README also states that a migration which has already run in production must not be edited. The repair has to be a new forward migration.

### How migration 004 repairs the issue

`server/migrations/004_fix_notes_content.sql` copies `body` into `content` only where `content` is still `NULL`:

```sql
UPDATE notes
SET content = body
WHERE content IS NULL;
```

This restores existing notes, leaves original `body` values unchanged, and does not overwrite rows that already have valid `content`. Empty databases are unaffected because the `UPDATE` matches no rows. New notes continue to be written by the application to both columns.

### Regression tests added

`test/notes-migration.test.js` uses the existing `migrate()` runner and a temporary migration directory so each file can be applied in order:

- `migration 003 leaves existing note content empty because the backfill condition is inverted`
- `migration 004 backfills existing note content from body after 003`
- `migration 004 preserves multiple existing notes and original body values`
- `migration 004 succeeds on an empty database`
- `migration 004 does not overwrite valid existing content`
- `newly inserted notes remain readable after migrations 001 through 004`
- `lead detail API shows restored note text after migration 004`
- `fresh seed notes populate body and content and are visible through the lead detail API`

The migration tests apply `001` and `002`, insert users, leads, and notes through the old `body` column, apply `003`, then apply `004`. They assert that `003` leaves `content` `NULL`, that `004` copies `body` into `content`, that multiple legacy notes are preserved, and that existing valid `content` is not overwritten. They do not stub `content` to `NULL` without running the migrations.

The seed regression test runs `server/seed.js` against a temporary database, checks that every seeded note has matching `body` and `content` values, and confirms the lead detail API returns that text.

### Actual test results

Before migration `004` existed, `node --test test/notes-migration.test.js` produced:

```
✔ migration 003 leaves existing note content empty because the backfill condition is inverted
✖ migration 004 backfills existing note content from body after 003
✖ migration 004 preserves multiple existing notes and original body values
✖ migration 004 succeeds on an empty database
✖ migration 004 does not overwrite valid existing content
✔ newly inserted notes remain readable after migrations 001 through 004
ℹ tests 6
ℹ pass 2
ℹ fail 4
```

The four failing tests stopped with:

```
AssertionError [ERR_ASSERTION]: expected migration file 004_fix_notes_content.sql to exist
```

A separate reproduction after `003` showed:

```
row after 003 { id: 1, body: 'Called the client, waiting on budget.', content: null }
api notes after 003 ... "text": null
```

After migration `004` was added, `node --test test/notes-migration.test.js` produced:

```
✔ migration 003 leaves existing note content empty because the backfill condition is inverted
✔ migration 004 backfills existing note content from body after 003
✔ migration 004 preserves multiple existing notes and original body values
✔ migration 004 succeeds on an empty database
✔ migration 004 does not overwrite valid existing content
✔ newly inserted notes remain readable after migrations 001 through 004
ℹ tests 6
ℹ pass 6
ℹ fail 0
```

Full suite `node --test`:

```
ℹ tests 11
ℹ pass 11
ℹ fail 0
```

`npm test` (`node --test test/`) failed on this machine with Node.js v24.12.0 before and after the Bug 5 change:

```
Error: Cannot find module 'C:\Users\vvini\Documents\GitHub\lead-desk\test'
code: 'MODULE_NOT_FOUND'
```

That failure is the existing `package.json` script passing a directory to `node --test`. It is outside Bug 5 and was left unchanged.

`npm run build` succeeded:

```
✓ 34 modules transformed.
✓ built in 636ms
```

### Follow-up: fresh seed notes and npm test

After the migration repair, two Bug 5 leftovers were fixed.

`server/seed.js` inserted notes with `INSERT INTO notes (lead_id, author_id, body, created_at)`. Because seeding runs after migrations, `004` could not backfill those new rows. The seed insert now writes the same follow-up text to both `body` and `content`. Existing seed names, counts, authors, and note wording are unchanged.

The seed regression test failed before that change with:

```
AssertionError [ERR_ASSERTION]: Expected values to be strictly equal:
+ actual - expected
+ null
- 'Follow-up 1: called, waiting on a reply.'
```

`package.json` now uses `"test": "node --test"`. On Node.js v24.12.0, `node --test test/` treats the directory as a module path. Bare `node --test` discovers the files under `test/`, including the migration and seed tests, and needs no extra packages.

Follow-up verification on Node.js v24.12.0:

`npm test`:

```
✔ migration 003 leaves existing note content empty because the backfill condition is inverted
✔ migration 004 backfills existing note content from body after 003
✔ migration 004 preserves multiple existing notes and original body values
✔ migration 004 succeeds on an empty database
✔ migration 004 does not overwrite valid existing content
✔ lead detail API shows restored note text after migration 004
✔ newly inserted notes remain readable after migrations 001 through 004
✔ fresh seed notes populate body and content and are visible through the lead detail API
ℹ tests 13
ℹ pass 13
ℹ fail 0
```

`node --test`:

```
ℹ tests 13
ℹ pass 13
ℹ fail 0
```

`npm run build`:

```
✓ 34 modules transformed.
✓ built in 2.57s
```
