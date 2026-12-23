
-- Restore content for existing notes where the new column is empty.
-- Keep already populated content unchanged.
UPDATE notes
SET content = body
WHERE content IS NULL OR content = '';
