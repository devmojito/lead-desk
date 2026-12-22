-- Indexes for GET /api/leads after the N+1 rewrite.
-- Query plans were checked with EXPLAIN QUERY PLAN on a 400-lead dataset.

-- notes(lead_id): the grouped note-count subquery previously scanned notes and
-- built a temp B-tree for GROUP BY. This covering index lets SQLite scan notes
-- in lead_id order.
CREATE INDEX idx_notes_lead_id ON notes(lead_id);

-- leads(created_at): admin and manager lists are WHERE 1 = 1 ORDER BY created_at DESC.
-- Without this index SQLite scans leads and sorts with a temp B-tree. With it,
-- the planner can read leads in created_at order and skip the sort.
CREATE INDEX idx_leads_created_at ON leads(created_at);

-- leads(team, owner_id, created_at): member lists filter
-- team = ? AND (owner_id = ? OR owner_id IS NULL).
-- The composite lets SQLite SEARCH by team instead of scanning every lead.
-- It does not replace leads(created_at): admin lists still prefer the
-- created_at index to avoid a temp sort, and the member OR predicate still
-- needs a temp sort after the team lookup.
CREATE INDEX idx_leads_team_owner_created ON leads(team, owner_id, created_at);
