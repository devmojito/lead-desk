-- Make enquiry submission IDs unique so duplicate form posts cannot create
-- a second lead. Existing rows are preserved: if two leads already share a
-- non-null submission_id, the earliest lead keeps that ID and later copies
-- have submission_id cleared. NULL submission IDs remain allowed for legacy
-- records and requests that omit the field.

UPDATE leads
SET submission_id = NULL
WHERE submission_id IS NOT NULL
  AND id NOT IN (
    SELECT MIN(id)
    FROM leads
    WHERE submission_id IS NOT NULL
    GROUP BY submission_id
  );

CREATE UNIQUE INDEX idx_leads_submission_id
  ON leads(submission_id)
  WHERE submission_id IS NOT NULL;
