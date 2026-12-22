-- Enforce idempotent enquiry submissions per non-null submission_id.
-- Multiple NULL submission_id values remain allowed.
CREATE UNIQUE INDEX IF NOT EXISTS idx_leads_submission_id
ON leads(submission_id)
WHERE submission_id IS NOT NULL;
