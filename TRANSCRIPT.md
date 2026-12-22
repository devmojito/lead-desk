<h1>Aditya:</h1> Refer to the [INSTRUCTIONS.md] file for the complete assignment requirements.

I have already forked and cloned the repository, so the project is set up locally. You may inspect the repository and its current state if needed.

Follow the instructions in INSTRUCTIONS.md strictly and carefully. Do not skip requirements or make assumptions about the intended implementation.

I have already skimmed through the codebase and have a basic understanding of what the application does.

Before Making Any Changes

Your first task is to investigate the existing codebase and identify potential issues corresponding to the six reported problems in the assignment.

For each issue:

Identify the relevant part of the codebase.
Explain what appears to be wrong.
Describe the likely root cause, backed by evidence from the code.
Explain how the issue could affect the application's behaviour.
Suggest a potential fix and the tests needed to verify it.
Important: Do Not Fix Anything Yet

Present your findings first in a clear, structured report.

I want to review your findings, understand the underlying problems, and evaluate your reasoning before authorising any code changes.

Do not modify files, implement fixes, refactor code, or make commits during this initial investigation phase.

Be thorough, objective, and evidence-driven. Distinguish between confirmed bugs and potential issues that require further investigation.

Once I have reviewed and approved the findings, we can proceed with implementing the fixes one issue at a time, following the assignment requirements.

<hr>

<h1>AI Agent:</h1> Analyzed INSTRUCTIONS.md:L1-70
Ran inspect git status and project files
Analyzed README.md:L1-79
Analyzed package.json:L1-24
Analyzed vite.config.js:L1-9
Analyzed app.js:L1-114
Analyzed db.js:L1-35
Analyzed index.js:L1-8
Analyzed migrate.js:L1-5
Analyzed seed.js:L1-58
Analyzed access.js:L1-11
Analyzed digest.js:L1-24
Analyzed mailer.js:L1-10
Analyzed 001_init.sql:L1-28
Analyzed 002_notes.sql:L1-7
Analyzed 003_notes_content.sql:L1-4
Analyzed helpers.js:L1-35
Analyzed leads.test.js:L1-40
Analyzed index.html:L1-12
Analyzed App.jsx:L1-51
Analyzed Dashboard.jsx:L1-41
Analyzed EnquiryForm.jsx:L1-44
Analyzed LeadDetail.jsx:L1-54
Analyzed LeadList.jsx:L1-42
Analyzed api.js:L1-25
Analyzed main.jsx:L1-5
Analyzed styles.css:L1-22
Ran check Node version, data dir, and tests · Exited with code 1

Here is the initial investigation report for all six reported problems in Lead Desk. **No files have been modified, installed, seeded, or committed.**

### Environment & Current Repo State
- **Git status:** On `main` at `5f0bd3d` (`Lead Desk 1.4.0`), clean except untracked `INSTRUCTIONS.md`.
- **Node version:** `v26.14.0` (satisfies `>=22.13` in package.json).
- **Dependencies / DB:** `node_modules/` is not installed yet (`npm test` currently fails with `ERR_MODULE_NOT_FOUND: Cannot find package 'express'`), and `data/` contains only `.gitkeep` (no seeded DB yet).
- **Important assignment constraints from INSTRUCTIONS.md & README.md:**
  - Migrations `001`–`003` are already applied in production and **must not be edited**; schema/data fixes must go into new numbered migrations.
  - Each of the 6 problems needs a regression test that fails before the fix and passes after it, plus write-ups in `INCIDENTS.md` (and `TRANSCRIPT.md` + commits at least every 30 minutes).
  - Fix the app as it is (do not rewrite it).

---

### Summary Table

| # | Reported Symptom | Status | Primary Location |
|---|---|---|---|
| 1 | Late-night leads missing from next morning's summary | **Confirmed bug** | digest.js |
| 2 | "Leads today" counter drops to zero in production | **Confirmed bug** | app.js, L53-L64 |
| 3 | Leads list takes several seconds with a few hundred leads | **Confirmed bug** | app.js, 001_init.sql, 002_notes.sql |
| 4 | Sales manager can see Accounts team leads | **Confirmed bug** (+ IDOR on 2 other routes) | access.js, app.js |
| 5 | Notes on every lead show up empty after latest migration | **Confirmed bug** (+ matching bug in seed script) | 003_notes_content.sql, seed.js |
| 6 | Duplicate thank-you emails and duplicate leads | **Confirmed bug** (+ missing UI guard) | app.js, 001_init.sql, EnquiryForm.jsx |

---

### 1. Leads Missing from the Morning Summary

- **Relevant code:** digest.js (and premise in README.md).
- **What is wrong:** `digestWindow()` specifies `+05:30` for `end`, but omits it for `start`:
  ```js
  // The server runs in the Mumbai region, so local midnight is IST midnight.
  const start = new Date(`${ymd}T00:00:00`);
  const end = new Date(`${ymd}T23:59:59.999+05:30`);
  ```
- **Root cause (confirmed):** In JavaScript, `new Date('YYYY-MM-DDT00:00:00')` without an offset is parsed in the **process's local timezone**. The comment and README assume AWS Lambda in `ap-south-1` (Mumbai) uses IST, but AWS Lambda defaults to **UTC** regardless of region.
  - For example, when the summary runs on `2026-12-22 09:00 IST` (`03:30Z`), `ymd` is `2026-12-21`.
  - Under `TZ=UTC`, `start` becomes `2026-12-21T00:00:00.000Z` (**05:30 IST**), while `end` is `2026-12-21T18:29:59.999Z` (**23:59:59.999 IST**).
  - Under `TZ=Asia/Kolkata` (a developer laptop in India), both evaluate to IST, hiding the bug locally.
- **Impact:** Under UTC, every lead arriving between **00:00:00.000 and 05:29:59.999 IST** (i.e., `18:30:00.000Z`–`23:59:59.999Z` of the prior UTC day — after-midnight/late-night IST) is excluded from the summary. On servers west of UTC it drops even more; on servers east of IST it pulls in the prior evening's leads.
- **Caveat worth noting:** Because `end` already has `+05:30`, a lead at e.g. `23:00 IST` (`17:30Z`) **is** included under UTC; specifically the **00:00–05:29 IST** post-midnight window is dropped (consistent with "late at night" / late UTC evening). Also note `created_at` uses ISO 8601 UTC with `.mmmZ` in both 001_init.sql and seed.js, so lexicographical comparison matches chronological order (a half-open `start, nextDayStart)` range would additionally guard against sub-millisecond timestamps if any were ever stored).
- **Suggested fix:** Add `+05:30` explicitly to `start` (i.e. `new Date(\`${ymd}T00:00:00.000+05:30\`)`) and optionally use a half-open upper bound `< nextDayStart` in `runDigest()`.
- **Suggested tests:** Test `digestWindow()` and `POST /api/internal/digest` (running the test or child process with `TZ=UTC` so it truly fails before the fix even on an IST laptop) with leads at:
  - `23:59:59.999 IST` the day before (excluded)
  - `00:00:00.000 IST` and `02:30:00.000 IST` yesterday (included — fails before fix)
  - `05:30:00.000 IST` and `23:59:59.999 IST` yesterday (included)
  - `00:00:00.000 IST` today (excluded)

---

### 2. "Leads today" Counter Drops Back to Zero

- **Relevant code:** [app.js, L53-L57, L62-L64, and polling in Dashboard.jsx.
- **What is wrong:** `leadsToday` and `counterDay` are stored in local closure variables inside `createApp()`.
- **Root cause (confirmed):**
  1. **Primary:** Per README.md, AWS Lambda runs multiple concurrent API copies and freezes/shuts down idle ones. Each instance keeps its own in-memory `leadsToday` initialized to `0`.
  2. **Secondary (same counter):** The day-rollover check runs only inside `POST /api/leads` (lines 53–56), not in `GET /api/stats` (lines 62–64). If no leads arrive after midnight, `/api/stats` returns yesterday's stale count.
  3. **Secondary (same counter):** `clock().toDateString()` uses the server's local timezone (UTC on Lambda), not IST, so "today" rolls over at 05:30 IST instead of 00:00 IST.
- **Impact:** In production, dashboard polls (every 10 s) hit different/restarted instances and show partial counts or drop back to `0` after cold starts/scale-out. On a single long-running dev laptop process it appears to work (though `node --watch` resets it on restart, and seeded/pre-existing leads for today are never counted).
- **Suggested fix:** Remove `leadsToday` / `counterDay` in-memory state and compute `GET /api/stats` directly from SQLite: `SELECT COUNT(*) AS count FROM leads WHERE created_at >= ? AND created_at < ?` using the IST day window derived from `clock()` (sharing a small IST day-window helper with `digest.js`). Adding an index on `leads(created_at)` keeps this ~10 ms query fast.
  - *Testability note:* `POST /api/leads` currently relies on SQLite's `DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))` rather than the injected `clock()`, so tests using a synthetic `clock` should either insert rows with explicit `created_at` values or we can pass `clock().toISOString()` on insert (keep changes minimal; flag before deciding).
- **Suggested tests:**
  - Start two separate `createApp({ db })` instances sharing the same database (simulating two Lambda containers); create leads via instance A and confirm instance B's `GET /api/stats` returns the same count (fails before fix — returns `0`).
  - Verify day rollover in IST on `GET /api/stats` without requiring a new `POST /api/leads`, including under `TZ=UTC` (leads at `00:30 IST` count for today; yesterday's `23:59:59.999 IST` lead does not).

---

### 3. Leads List Takes Several Seconds to Load

- **Relevant code:** app.js, 001_init.sql, 002_notes.sql.
- **What is wrong:** `GET /api/leads` fetches all matching leads and then runs two queries **inside `.map()`** for every lead:
  - `SELECT name FROM users WHERE id = ?` (when `owner_id` is non-null)
  - `SELECT COUNT(*) AS count FROM notes WHERE lead_id = ?` (for every lead)
- **Root cause (confirmed):** Classic **1 + 2N (N+1) query pattern** against a hosted SQLite database where every query is a ~10 ms network round trip (README.md).
  - With the seeded 400 leads in seed.js (267 with an `owner_id`, 133 unassigned), an admin request runs `1 + 267 + 400 = 668` sequential queries (plus 1 for `requireUser` = **669** total; up to **801** if all leads have owners) — **~6.7–8.0 seconds** of pure round-trip latency.
  - Contributing schema factor: there are no indexes on `notes(lead_id)` or `leads(created_at)` (or `(team, owner_id, created_at)`), causing full scans on `notes` per lead and sorts on `leads`.
- **Impact:** Response time grows linearly with lead count (`O(N)` network round trips). Notice the route also uses `SELECT *`, sending `message`, `email`, `phone`, and `submission_id` even though LeadList.jsx only renders `name`, `team`, `owner_name`, `notes_count`, and `created_at` (minor payload overhead; keep existing response fields unless you want to trim).
- **Suggested fix:**
  1. Replace the per-row loop with **1 SQL query** using `LEFT JOIN users` for `owner_name` and a `LEFT JOIN` aggregated subquery (`SELECT lead_id, COUNT(*) AS notes_count FROM notes GROUP BY lead_id`) with `COALESCE(..., 0) AS notes_count`. (This avoids row multiplication and keeps `leads.*` columns intact.)
  2. Add a new migration creating indexes on `notes(lead_id)` and `leads(created_at)` (and optionally `leads(team, owner_id)`).
  3. Total queries drop from ~669 to **2** (1 for `requireUser` + 1 for the list, ~20 ms over 10 ms RTT).
- **Suggested tests:** Seed e.g. 100–400 leads with a mix of assigned/unassigned owners and 0–2 notes each, instrument `db.prepare` (or count statement executions) during `GET /api/leads`, assert query count is constant (`<= 2`, failing with hundreds before the fix), and assert `owner_name` (including `null`) and `notes_count` (including `0`) match expected values.

---

### 4. Sales Manager Can See Accounts Team Leads

- **Relevant code:** access.js and app.js.
- **What is wrong:**
  1. **Primary (`access.js` line 6):**
     ```js
     if (user.role === 'admin' || user.role === 'manager') return { where: '1 = 1', params: [] };
     ```
     This directly contradicts the documented rule right above it (lines 2–4): managers should see *"every lead in their team"*, not every lead.
  2. **Additional confirmed authorization bypass (`app.js` lines 81–106):** Neither `GET /api/leads/:id` nor `POST /api/leads/:id/notes` calls `leadScope(req.user)`. They query `WHERE id = ?` with no ownership/team filter at all.
- **Root cause (confirmed):** Overly broad role check in `leadScope()` plus missing object-level authorization checks on the detail and note-creation endpoints.
- **Impact:**
  - Any `manager` (both sales manager Ravi Menon and accounts manager Meera Shah) sees both teams' leads in `GET /api/leads`.
  - Any authenticated `manager` **or `member`** can read any out-of-team (or other member's assigned) lead and its notes via `GET /api/leads/:id`, and post notes to it via `POST /api/leads/:id/notes`, simply by iterating sequential lead IDs (IDOR / BOLA).
- **Suggested fix:**
  1. In access.js, restrict:
     - `admin` → `{ where: '1 = 1', params: [] }`
     - `manager` → `{ where: 'leads.team = ?', params: [user.team] }`
     - `member` → `{ where: 'leads.team = ? AND (leads.owner_id = ? OR leads.owner_id IS NULL)', params: [user.team, user.id] }`
     - Any unexpected role → fail closed (`{ where: '1 = 0', params: [] }`).
  2. Enforce `leadScope(req.user)` in both `GET /api/leads/:id` and `POST /api/leads/:id/notes` using `WHERE leads.id = ? AND ${scope.where}`, returning `404` when not found/out of scope (avoids leaking existence of other teams' lead IDs; let me know if you prefer `403`).
- **Suggested tests:**
  - Matrix test on `GET /api/leads` for `admin`, `sales manager`, `accounts manager`, `sales member`, and `accounts member` against sales/accounts leads (assigned to self, assigned to teammate, unassigned).
  - Verify `GET /api/leads/:id` and `POST /api/leads/:id/notes` deny cross-team access for managers and members (and other members' assigned leads for members), while still allowing in-scope access and admins.

---

### 5. Notes Show Up Empty After Latest Migration

- **Relevant code:** 003_notes_content.sql, seed.js, app.js, LeadDetail.jsx.
- **What is wrong:**
  1. **Primary (`003_notes_content.sql` line 4):**
     ```sql
     ALTER TABLE notes ADD COLUMN content TEXT;
     UPDATE notes SET content = body WHERE content IS NOT NULL;
     ```
     The `WHERE` clause is inverted: the newly added `content` column is `NULL` for every existing row, so `WHERE content IS NOT NULL` updates **0 rows**.
  2. **Secondary confirmed bug (`seed.js` line 35):**
     ```js
     const insertNote = db.prepare('INSERT INTO notes (lead_id, author_id, body, created_at) VALUES (?, ?, ?, ?)');
     ```
     `seed.js` runs `migrate(db)` first and then inserts notes into `body` only, leaving `content` as `NULL`. Meanwhile app.js already dual-writes both `body` and `content`.
- **Root cause (confirmed):** Inverted NULL check in migration `003`, compounded by `seed.js` not being updated to dual-write `content` when `GET /api/leads/:id` switched to reading `notes.content AS text`.
- **Impact:** Every pre-migration note (and every note inserted by `npm run seed`) has `content = NULL`. `GET /api/leads/:id` returns `text: null`, and LeadDetail.jsx renders an empty `<p>` (styled with `min-height: 1em` in styles.css, appearing as blank boxes). Notes created via `POST /api/leads/:id/notes` after `003` already populate `content` and are unaffected.
- **Suggested fix:**
  1. **Do not edit `003_notes_content.sql`** (per README, it has already run in production).
  2. Add a new migration (e.g., `004_backfill_notes_content.sql`):
     ```sql
     UPDATE notes SET content = body WHERE content IS NULL;
     ```
     This is idempotent and leaves any newer rows with non-null `content` untouched.
  3. Update seed.js and L54 to insert both `body` and `content`.
  4. *Design choice:* Keep `SELECT notes.content AS text` in `GET /api/leads/:id` rather than `COALESCE(notes.content, notes.body)`, so reads don't silently mask an un-backfilled `content` column (and regression tests genuinely verify the migration).
- **Suggested tests:**
  - Apply migrations `001`–`003`, insert a legacy note with only `body` (leaving `content = NULL`), also insert a post-`003` note whose `content` differs from `body` to verify non-null `content` is preserved, then apply remaining migrations (`004+`). Assert `GET /api/leads/:id` returns the backfilled `text` for the legacy note and preserves the newer note's `content` (fails before adding `004`).
  - Verify `seed.js` populates `notes.content` as well (or test the insert expectation directly).

---

### 6. Duplicate Thank-You Emails and Duplicate Leads

- **Relevant code:** 001_init.sql, app.js, EnquiryForm.jsx.
- **What is wrong:**
  1. **No uniqueness constraint:** `leads.submission_id` is a plain nullable `TEXT` column with no `UNIQUE` index.
  2. **No deduplication & wrong operation order in `POST /api/leads`:** `submission_id` is inserted verbatim without checking for duplicates, and `await mailer.send(...)` (lines 43–47, an async network delay) runs **before** the DB `INSERT` (lines 49–51).
  3. **No client-side in-flight guard (`EnquiryForm.jsx`):** The form already reuses a single `submissionId` per attempt and only rotates it after success (good), but it never disables the `Send` button or guards `submit()` while a request is in flight.
- **Root cause (confirmed):** Missing atomic idempotency guard at the database layer, compounded by sending the email before persisting the lead (creating a race window even if a check-then-insert were added) and no double-submit guard in the UI.
- **Impact:** When a mobile user double-taps `Send` (or a client retries a timed-out request), both requests—even hitting different Lambda instances—call `mailer.send` and insert separate rows into `leads`, sending two thank-you emails and showing duplicate entries (which also inflates the dashboard count).
- **Suggested fix:**
  1. Add a new migration with a partial unique index so multiple `NULL` `submission_id` values remain allowed:
     ```sql
     CREATE UNIQUE INDEX idx_leads_submission_id
     ON leads(submission_id)
     WHERE submission_id IS NOT NULL;
     ```
     *(Production rollout caveat: if an existing production database already contains duplicate non-null `submission_id` rows from this bug, `CREATE UNIQUE INDEX` will fail and `migrate()` will roll back—worth noting in `INCIDENTS.md` so prod duplicates are audited/cleaned before applying the index.)*
  2. In `POST /api/leads`:
     - Normalize `submission_id` (trim non-empty strings; treat missing/blank strings as `null` so two unrelated empty strings never collide).
     - Perform the `INSERT` **before** calling `await mailer.send(...)`, using the `UNIQUE` index as the atomic claim (catching `UNIQUE` constraint failure or using `ON CONFLICT(submission_id) WHERE submission_id IS NOT NULL DO NOTHING`).
     - If the insert wins: send the email (`to: email.trim()`) and return `201 { id }`.
     - If it conflicts: skip `mailer.send`, look up the existing lead's `id`, and return `200 { id, duplicate: true }` (or `200 { id }`).
     - *Trade-off to note:* If `mailer.send` fails after `INSERT` succeeds, the lead is preserved and won't duplicate on retry, though the thank-you email wouldn't be resent without an outbox/retry flag (`welcome_sent_at`). Mentioning this trade-off avoids over-engineering while keeping it visible.
  3. In EnquiryForm.jsx, add a `submitting` state (or ref guard) to disable `Send` and ignore duplicate submits while in flight (as UX defense-in-depth; server+DB remain the source of truth).
- **Suggested tests:**
  - Sequential retry: send two `POST /api/leads` requests with the same `submission_id`; assert 1 row in `leads`, 1 row in `outbox`, second returns the same `id` (fails before fix).
  - Concurrent double-tap: fire two `POST /api/leads` requests simultaneously with `Promise.all` and the same `submission_id`; assert 1 row in `leads` and 1 row in `outbox` (catches check-then-insert and email-before-insert bugs).
  - Missing/null/empty `submission_id`: verify two distinct enquiries without a `submission_id` (or with `""`) still both succeed as separate leads.

---

### Additional Observations (Outside the Six Reported Bugs)

These are real findings in the codebase, flagged separately so we don't change unintended behavior without your approval:
- **`POST /api/internal/digest` has no auth check** (app.js): Currently called directly from Dashboard.jsx for demo convenience, so adding auth would break the UI button unless coordinated.
- **Header-based identity (`x-user-id`)** (app.js): Explicitly intentional for this demo app per README.md; should stay as-is.
- **Non-string request fields in `POST /api/leads`** (app.js): Sending non-string `name`/`email`/`message` (e.g. numbers/arrays) would throw a `TypeError` instead of returning `400`.
- **Minor trim mismatch in `POST /api/leads`** (app.js): `mailer.send` passes untrimmed `email` while the `INSERT` stores `email.trim()`.
- **No pagination on `GET /api/leads`**: Fine for a few hundred leads once N+1 is fixed, worth noting as a future scaling item.
- **Missing test coverage / duplicate-run safety in digest**: Calling `POST /api/internal/digest` twice on the same day would send two summary emails (no dedup table/record for sent digests); not requested, just noted.
- **Docs accuracy**: README.md states Lambda in `ap-south-1` has an IST server clock, which is false; worth deciding whether to leave untouched as original context or clarify.

---

### Decisions to Confirm Before Implementing

1. **Out-of-scope status code on `/api/leads/:id` and `/api/leads/:id/notes`:** Prefer `404` (doesn't leak existence) or `403`?
2. **Duplicate submission response on `POST /api/leads`:** Prefer `200 { id, duplicate: true }` (or `200 { id }`)?
3. **Additional observations:** Keep scope strictly to the 6 reported issues (recommended for small, readable diffs), or also include any of the small defensive fixes (`typeof` string checks, trimming `email` passed to mailer, etc.)?
4. **Setup & git workflow:** Once approved, I'll run `npm install` (and check whether to run `npm run seed`), then tackle one issue at a time with a failing test first, minimal fix, passing test, `INCIDENTS.md` entry, and commit per issue.

Let me know which findings and decisions you approve, and which issue you'd like to start with.


<hr>


<h1>Aditya:</h1> I have reviewed your findings and the identified bugs and issues. You can now proceed with implementing the fixes.

However, follow a structured approach throughout the process to ensure that the fixes address the actual root causes without introducing regressions.

Phase 1: Verify the Existing Application (Before Fixes)

Before making any code changes:

Set up and run the application locally.
Explore the application and verify its current behaviour.
Test the reported issues wherever possible to reproduce them.
Examine the application's current state and document the observed behaviour.
Identify any additional issues you discover during this process.

Important: Establish a clear baseline of the application's behaviour before implementing any fixes. Do not modify the code during this phase.

Phase 2: Implement the Fixes

Once you have verified the existing application:

Implement the fixes for the identified issues, addressing their actual root causes.
Keep changes minimal, focused, and consistent with the existing architecture.
Avoid unnecessary refactoring or rewriting existing functionality.
Follow clean, secure, and maintainable coding practices.
Ensure that one fix does not negatively affect other parts of the application.
Phase 3: Write and Run Tests

After implementing the fixes:

Write appropriate tests for each identified issue.
Ensure that the tests validate the expected behaviour and prevent the same bugs from recurring.
Run the complete test suite using the commands specified in the README.
Verify that all tests pass.
Test the application manually again to confirm that the reported issues are resolved.
Check for regressions and unexpected behaviour introduced by the changes.
Phase 4: Verify and Document

Once implementation and testing are complete:

Compare the application's behaviour before and after the fixes.
Verify that all six reported issues have been addressed.
Document each issue, including:
How the issue was identified.
Its actual root cause.
The changes made to resolve it.
The tests added and their results.
Update INCIDENTS.md as required by the assignment.
Ensure all submission requirements in INSTRUCTIONS.md are satisfied.
Important Guidelines
Follow INSTRUCTIONS.md strictly throughout the implementation.
Do not skip the initial application verification.
Do not assume an issue is fixed simply because the code has been changed. Verify it through tests and actual application behaviour.
Do not introduce unnecessary dependencies or architectural changes.
Preserve the existing application functionality.
Keep the implementation readable, maintainable, and easy to review.
Maintain the repository's commit history and follow the assignment's commit frequency requirements.

Expected outcome: A properly functioning Lead Desk application with all six reported issues resolved, appropriate regression tests in place, all tests passing, and clear documentation of the investigation and fixes.



<hr>


<h1>AI Agent:</h1> Ran check dotfiles and gitignore
Ran install dependencies, seed database, run baseline tests
Ran inspect seeded DB and reproduce digest bug
Ran reproduce all six reported bugs against baseline
Ran reproduce migration 003, notes IDOR, and frontend build
Created regressions.test.js
Ran run tests before fixes to confirm regressions fail · Exited with code 1
Edited digest.js
Edited app.js
Ran verify digest and leadsToday regression tests pass
Ran commit fixes for issues 1 and 2
Edited access.js
Edited app.js
Created 006_indexes.sql
Ran verify and commit fixes for issues 3 and 4
Created 004_backfill_notes_content.sql
Created 005_unique_submission_id.sql
Edited seed.js
Edited app.js
Edited EnquiryForm.jsx
Ran run full test suite, build frontend, verify migrations untouched
Ran commit fixes for issues 5 and 6 and regression tests
Ran migrate seeded DB and verify all six fixes end-to-end
Created INCIDENTS.md
Ran commit INCIDENTS.md and inspect git history and diff stat

All six reported issues in Lead Desk are fixed, verified against both automated regression tests and the upgraded seeded database, documented in INCIDENTS.md, and committed in 7 clean commits on `main` (ahead of `origin/main`). Migrations `001`–`003` were not modified.

### Before vs. After Verification

| # | Issue | Before (`5f0bd3d`) | After (`49a26ef`) |
|---|---|---|---|
| 1 | Morning digest (`TZ=UTC`) | `start` was `2026-12-21T00:00:00.000Z` (`05:30 IST`); dropped `01:00 IST` lead (`count: 1`) | `istDayWindow` parses `+05:30` explicitly and queries `[start, nextStart)` (`count: 2`) |
| 2 | `Leads today` counter | Instance A: `1`, Instance B: `0`, next day without `POST`: `1` | Backed by `leads` table using IST day window; A & B: `1`, next day: `0`, seeded DB: `9` |
| 3 | `GET /api/leads` (400 leads) | `669` SQL queries (~`6.69 s` at 10 ms/query), 0 custom indexes | `2` SQL queries (~`20 ms` at 10 ms/query) via single `LEFT JOIN` query + covering indexes |
| 4 | Access control & IDOR | Ravi (`manager`, `sales`): `400` (`134` accounts); Meera (`manager`, `accounts`): `400` (`266` sales); cross-team detail `200`, note `201` | Ravi: `266` (`0` accounts); Meera: `134` (`0` sales); cross-team detail & note `404` |
| 5 | Empty notes after migration | `399/399` seeded notes had `content: null` (`text: null`); `001→002→insert→003` left `content: null` | Migration `004` backfills `WHERE content IS NULL` (`399/399` populated); `seed.js` dual-writes `body` and `content` |
| 6 | Duplicate leads & emails | Concurrent + sequential `submission_id`: `[201, 201, 201]`, `3` leads, `3` emails | Partial unique index (`005`) + `INSERT ... ON CONFLICT DO NOTHING` before `mailer.send()` + `EnquiryForm` guard: `[201, 200, 200]`, `1` lead, `1` trimmed email |

### Changes & Commits
- `f268d48` — digest.js: added `istDayWindow()`, fixed `+05:30` start boundary, switched `runDigest()` to half-open `start, nextStart)`.
- `aacac3d` — [app.js: removed in-memory `leadsToday`/`counterDay`, computed `GET /api/stats` from SQLite using `istDayWindow(clock())`, passed `clock().toISOString()` on insert.
- `1e609b2` — access.js, app.js, 006_indexes.sql: replaced N+1 loop with single `LEFT JOIN` query, added indexes (`idx_leads_created_at`, `idx_leads_team_owner`, `idx_notes_lead_id`), restricted managers to their own team (fail-closed for unknown roles), and enforced `leadScope` on `GET /api/leads/:id` and `POST /api/leads/:id/notes`.
- `eef2fba` — 004_backfill_notes_content.sql, seed.js: backfilled `notes.content` where `NULL` and updated seeding to dual-write both columns.
- `2e856c4` — 005_unique_submission_id.sql, app.js, EnquiryForm.jsx: added partial unique index, validated/normalized `submission_id`, claimed rows atomically before sending trimmed thank-you email, and added `submitting` + `useRef` guard to prevent rapid double-submits.
- `7d9e79c` — regressions.test.js: 9 new tests (8 confirmed failing before the fixes, 1 verifying blank/omitted `submission_id` stays distinct).
- `49a26ef` — INCIDENTS.md: full write-up of investigations, root causes, fixes, verification, production caveats, and out-of-scope observations.

### Verification Run
- **`npm test`:** `13/13` passing (`4` existing + `9` new regression tests).
- **`npm run build`:** clean Vite production build (`34` modules transformed).
- **`npm run migrate` on seeded `data/lead-desk.db`:** applied `004`, `005`, `006`; `EXPLAIN QUERY PLAN` confirmed covering index usage on `idx_leads_created_at` and `idx_notes_lead_id`.
- **`git diff 5f0bd3d -- server/migrations/001_init.sql server/migrations/002_notes.sql server/migrations/003_notes_content.sql`:** empty.
- Note: Verification against the upgraded app was done programmatically via HTTP requests and `node:test` plus a clean Vite build (I did not click through the React UI in a browser; let me know if you want to run a live browser check).

### Remaining Submission Items for You
- Add `TRANSCRIPT.md` with your unedited AI chat transcript (or share link), as required by INSTRUCTIONS.md.
- Decide whether to keep or remove the untracked `INSTRUCTIONS.md` file.
- Push your commits (`git push`) to your public GitHub fork.
- Before applying migration `005` to any real pre-existing production DB, deduplicate any existing duplicate non-null `submission_id` rows first (noted in INCIDENTS.md).