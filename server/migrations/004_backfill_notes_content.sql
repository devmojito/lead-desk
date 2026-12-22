-- Backfill notes.content for rows missed by 003_notes_content.sql,
-- which checked `WHERE content IS NOT NULL` instead of `WHERE content IS NULL`.
UPDATE notes SET content = body WHERE content IS NULL;
