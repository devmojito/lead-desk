import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, cpSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { openDb, migrate } from '../server/db.js';

test('migration restores existing note content from body', () => {
  const legacyDir = mkdtempSync(join(tmpdir(), 'lead-desk-'));

  const db = openDb(':memory:');

  try {
    const migrationsDir = resolve('server/migrations');

    for (const file of [
      '001_init.sql',
      '002_notes.sql',
      '003_notes_content.sql',
    ]) {
      cpSync(join(migrationsDir, file), join(legacyDir, file));
    }

    migrate(db, legacyDir);

    db.prepare(`
      INSERT INTO users (id, name, email, role, team)
      VALUES (1, 'Test User', 'test@example.com', 'admin', 'sales')
    `).run();

    const lead = db.prepare(`
      INSERT INTO leads (name, email, message)
      VALUES ('Test Lead', 'lead@example.com', 'Hello')
    `).run();

    db.prepare(`
      INSERT INTO notes (lead_id, author_id, body)
      VALUES (?, 1, 'Original note content')
    `).run(Number(lead.lastInsertRowid));

    migrate(db);

    const note = db.prepare('SELECT body, content FROM notes').get();

    assert.equal(note.content, 'Original note content');
  } finally {
    db.close();
    rmSync(legacyDir, { recursive: true, force: true });
  }
});
