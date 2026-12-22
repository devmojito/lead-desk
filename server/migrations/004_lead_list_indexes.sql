CREATE INDEX idx_leads_created_at
ON leads(created_at);

CREATE INDEX idx_leads_team_owner_created
ON leads(team, owner_id, created_at);

CREATE INDEX idx_notes_lead_id
ON notes(lead_id);