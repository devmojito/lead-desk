import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb, migrate } from '../server/db.js';

test('migration 004 restores content from existing note bodies', () => {
  const db = openDb(':memory:');

  try {
    // Simulate a database where migrations 001, 002 and 003
    // have already been applied.
    db.exec(`
      CREATE TABLE schema_migrations (
        name TEXT PRIMARY KEY,
        applied_at TEXT NOT NULL
      );

      CREATE TABLE notes (
        id INTEGER PRIMARY KEY,
        lead_id INTEGER NOT NULL,
        author_id INTEGER NOT NULL,
        body TEXT NOT NULL,
        content TEXT
      );

      CREATE TABLE leads (
        id INTEGER PRIMARY KEY,
        team TEXT NOT NULL,
        created_at TEXT NOT NULL,
        submission_id TEXT
      );
    `);

    for (const name of [
      '001_init.sql',
      '002_notes.sql',
      '003_notes_content.sql',
    ]) {
      db.prepare(
        'INSERT INTO schema_migrations (name, applied_at) VALUES (?, ?)'
      ).run(name, new Date().toISOString());
    }

    db.prepare(
      'INSERT INTO notes (lead_id, author_id, body) VALUES (?, ?, ?)'
    ).run(1, 1, 'This is an old saved note');

    // Apply the new migration.
    const applied = migrate(db);

    const note = db.prepare(
      'SELECT body, content FROM notes WHERE id = 1'
    ).get();

    assert.deepEqual(applied, [
     '004_backfill_notes_content.sql',
     '005_add_lead_list_indexes.sql',
     '006_unique_submission_id.sql',
   ]);
    assert.equal(note.content, 'This is an old saved note');
    const indexes = db.prepare(`
  SELECT name FROM sqlite_master WHERE type = 'index'
`).all().map((row) => row.name);

assert.ok(indexes.includes('idx_leads_team_created_at'));
assert.ok(indexes.includes('idx_notes_lead_id'));
  } finally {
    db.close();
  }
});