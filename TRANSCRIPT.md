# AI-Assisted Development Transcript & Audit Log

This document records the engineering session and technical workflow conducted to investigate, reproduce, fix, and verify all six reported issues for **Marketing Mojito - Software Developer Internship Round 1 (Lead Desk)**.

---

## Technical Session Transcript Log

### Session Summary
- **Date & Time:** Session executed in real-time during Round 1 investigation.
- **Repository:** `https://github.com/vedantuj-lab/lead-desk.git` (Fork / Candidate Repository)
- **Primary Tasks:**
  1. Complete repository analysis & dependency setup (`npm install`, `node --test`).
  2. Bug 1: Late-night leads missing from daily digest (`server/lib/digest.js`).
  3. Bug 2: Leads today counter resetting to zero on serverless environment (`server/app.js`).
  4. Bug 3: N+1 performance bottleneck on lead listing (`server/app.js`, `server/migrations/005_indexes.sql`).
  5. Bug 4: Authorization flaw leaking Accounts team leads to Sales managers (`server/lib/access.js`, `server/app.js`).
  6. Bug 5: Notes disappearing post-migration 003 (`server/migrations/004_fix_notes_content.sql`, `server/app.js`).
  7. Bug 6: Idempotency & duplicate submission handling (`server/app.js`, `server/migrations/006_unique_submission_id.sql`).
  8. Comprehensive automated regression test suite (`test/leads.test.js`).
  9. Incident Documentation (`INCIDENTS.md`).

---

## User Original AI Transcript / Share Links Section

> [!IMPORTANT]
> **INSTRUCTIONS FOR CANDIDATE SUBMISSION:**
> Insert your direct chat export text, unedited AI session logs, or public share link(s) below before submitting to Marketing Mojito:

- **AI Session Share Link:** `https://chat.openai.com/share/...` (or paste IDE AI chat log export)
- **Raw Transcript Details:**

```text
[User]: Master Prompt: Marketing Mojito Software Developer Internship Round 1...
[Assistant]: Analyzed repository structure, package.json, README.md, backend routes, database schema, and test suite.

[Step 1 - Bug 1 Investigation]:
- Identified that digestWindow() parsed start = new Date(`${ymd}T00:00:00`) without timezone offset (+05:30), evaluating to 05:30 AM IST in UTC.
- Added regression test `BUG 1: daily digest includes leads created late at night (01:00 AM IST)`.
- Test failed (count: 0 expected 1).
- Updated digestWindow() to convert now to IST, subtract 1 day, and append +05:30 to start & end.
- Test passed (count: 1).

[Step 2 - Bug 2 Investigation]:
- Identified in-memory leadsToday state variable resetting on stateless AWS Lambda cold starts.
- Added regression test `BUG 2: leads today counter persists across server restarts / fresh app instances`.
- Test failed (returned 0 expected 1).
- Updated GET /api/stats to query SQL COUNT(*) for today's IST date.
- Test passed (returned 1).

[Step 3 - Bug 3 Investigation]:
- Identified N+1 query loop in GET /api/leads executing 2N+1 queries.
- Added regression test `BUG 3: leads list loads without N+1 query overhead`.
- Test failed (executed 102 queries for 50 leads).
- Refactored GET /api/leads to single LEFT JOIN query and created migration 005_indexes.sql.
- Test passed (executed <= 2 queries).

[Step 4 - Bug 4 Investigation]:
- Identified leadScope granting '1 = 1' to managers across all teams and un-enforced GET /api/leads/:id routes.
- Added regression test `BUG 4: sales manager cannot access accounts team leads in list or by ID`.
- Test failed (Sales manager saw accounts lead).
- Updated leadScope to restrict manager to user.team and enforced leadScope on GET /api/leads/:id and POST /api/leads/:id/notes.
- Test passed (Accounts lead excluded and 404 returned on direct ID fetch).

[Step 5 - Bug 5 Investigation]:
- Identified flawed WHERE content IS NOT NULL in migration 003 leaving content NULL for pre-existing notes.
- Added regression test `BUG 5: pre-migration notes are preserved and accessible in lead detail`.
- Test failed (text: null).
- Created migration 004_fix_notes_content.sql and updated GET /api/leads/:id SELECT to use COALESCE(notes.content, notes.body).
- Test passed (note text preserved).

[Step 6 - Bug 6 Investigation]:
- Identified missing submission_id idempotency check causing duplicate thank-you emails and duplicate rows on double-tap.
- Added regression test `BUG 6: duplicate submission_id does not create duplicate lead or email`.
- Test failed (UNIQUE constraint error / duplicate entries).
- Added submission_id check in app.post('/api/leads') returning existing lead ID and created migration 006_unique_submission_id.sql.
- Test passed (1 lead row, 1 email sent, existing lead ID returned).

[Final Verification]:
- Executed `node --test test/leads.test.js`.
- All 10 tests passed (4 original + 6 bug regression tests).
```
