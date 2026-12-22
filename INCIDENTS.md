# Incidents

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
