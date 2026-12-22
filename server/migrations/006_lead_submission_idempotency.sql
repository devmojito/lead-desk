-- Track processed form submissions without deleting existing leads.
CREATE TABLE lead_submissions (
  submission_id TEXT PRIMARY KEY,
  lead_id INTEGER NOT NULL REFERENCES leads(id)
);

-- Preserve existing submissions by mapping each ID to its earliest lead.
INSERT OR IGNORE INTO lead_submissions (submission_id, lead_id)
SELECT submission_id, MIN(id)
FROM leads
WHERE submission_id IS NOT NULL AND submission_id <> ''
GROUP BY submission_id;
