-- Repair notes whose content was left NULL by migration 003.
-- 003 added `content` and then copied `body` only WHERE content IS NOT NULL.
-- Newly added columns start as NULL, so existing notes were never backfilled.
-- Copy body into content only when content is still missing, so later valid
-- writes are preserved. The original body values are left unchanged.
UPDATE notes
SET content = body
WHERE content IS NULL;
