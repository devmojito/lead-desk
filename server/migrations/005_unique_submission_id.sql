-- A form submission id identifies one enquiry. First normalize blank ids so
-- distinct leads without a real submission id are never treated as duplicates.
UPDATE leads SET submission_id = NULL WHERE TRIM(submission_id) = '';

-- Clean up any duplicates created before the API enforced idempotency, moving
-- their notes to the earliest lead so no note history is lost.
UPDATE notes
SET lead_id = (
  SELECT MIN(leads.id)
  FROM leads
  WHERE leads.submission_id = (SELECT submission_id FROM leads WHERE id = notes.lead_id)
)
WHERE lead_id IN (
  SELECT id FROM leads
  WHERE submission_id IS NOT NULL
    AND id NOT IN (SELECT MIN(id) FROM leads WHERE submission_id IS NOT NULL GROUP BY submission_id)
);

DELETE FROM leads
WHERE submission_id IS NOT NULL
  AND id NOT IN (SELECT MIN(id) FROM leads WHERE submission_id IS NOT NULL GROUP BY submission_id);

CREATE UNIQUE INDEX idx_leads_submission_id ON leads (submission_id) WHERE submission_id IS NOT NULL;
