-- Preserve any existing leads while clearing duplicate keys left by older
-- versions that accepted submission IDs without enforcing idempotency.
UPDATE leads
SET submission_id = NULL
WHERE submission_id IS NOT NULL
  AND id <> (
    SELECT MIN(duplicate.id)
    FROM leads AS duplicate
    WHERE duplicate.submission_id = leads.submission_id
  );

CREATE UNIQUE INDEX leads_submission_id_unique
  ON leads (submission_id)
  WHERE submission_id IS NOT NULL;

CREATE INDEX leads_team_created_at
  ON leads (team, created_at DESC);

CREATE INDEX notes_lead_id
  ON notes (lead_id);
