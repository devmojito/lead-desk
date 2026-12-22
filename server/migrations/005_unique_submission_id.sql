
-- Prevent duplicate leads from the same non-empty submission ID.
CREATE UNIQUE INDEX IF NOT EXISTS idx_leads_submission_id
    ON leads (submission_id)
    WHERE submission_id IS NOT NULL
    AND submission_id != '';
