
-- Prevent the same form submission from creating multiple leads.
-- NULL and empty submission IDs are excluded.
CREATE UNIQUE INDEX IF NOT EXISTS idx_leads_submission_id_unique
ON leads(submission_id)
WHERE submission_id IS NOT NULL
  AND submission_id <> '';
