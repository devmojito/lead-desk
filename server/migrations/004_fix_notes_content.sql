-- Copy existing notes from body to content column where content was left NULL by migration 003
UPDATE notes SET content = body WHERE content IS NULL OR content = '';
