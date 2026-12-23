-- Migration 003 added the `content` column but its UPDATE only matched rows
-- where content was already non-null, so existing notes kept NULL content.
UPDATE notes SET content = body WHERE content IS NULL;
