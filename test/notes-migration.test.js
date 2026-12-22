import { test } from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDb, migrate } from '../server/db.js';
import { createApp } from '../server/app.js';
import { startTestServer, addUser } from './helpers.js';

const MIGRATIONS_DIR = join(dirname(fileURLToPath(import.meta.url)), '../server/migrations');
const MIGRATION_004 = '004_fix_notes_content.sql';

function withTempMigrations(run) {
  const dir = mkdtempSync(join(tmpdir(), 'lead-desk-migrations-'));
  try {
    return run(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function copyMigration(dir, name) {
  const source = join(MIGRATIONS_DIR, name);
  assert.equal(existsSync(source), true, `expected migration file ${name} to exist`);
  copyFileSync(source, join(dir, name));
}

function applyMigrations(db, dir, names) {
  for (const name of names) copyMigration(dir, name);
  return migrate(db, dir);
}

function insertLegacyNote(db, { leadId, authorId, body }) {
  return db
    .prepare('INSERT INTO notes (lead_id, author_id, body) VALUES (?, ?, ?)')
    .run(leadId, authorId, body);
}

test('migration 003 leaves existing note content empty because the backfill condition is inverted', () => {
  withTempMigrations((dir) => {
    const db = openDb(':memory:');
    applyMigrations(db, dir, ['001_init.sql', '002_notes.sql']);

    db.prepare(
      "INSERT INTO users (id, name, email, role, team) VALUES (1, 'Asha Rao', 'asha@test.example', 'admin', 'sales')",
    ).run();
    db.prepare(
      "INSERT INTO leads (id, name, email, message) VALUES (1, 'Lead One', 'lead@test.example', 'Need a quote')",
    ).run();
    insertLegacyNote(db, { leadId: 1, authorId: 1, body: 'Called the client, waiting on budget.' });

    applyMigrations(db, dir, ['003_notes_content.sql']);

    const note = db.prepare('SELECT body, content FROM notes WHERE id = 1').get();
    assert.equal(note.body, 'Called the client, waiting on budget.');
    assert.equal(note.content, null);
  });
});

test('migration 004 backfills existing note content from body after 003', () => {
  withTempMigrations((dir) => {
    const db = openDb(':memory:');
    applyMigrations(db, dir, ['001_init.sql', '002_notes.sql']);

    db.prepare(
      "INSERT INTO users (id, name, email, role, team) VALUES (1, 'Asha Rao', 'asha@test.example', 'admin', 'sales')",
    ).run();
    db.prepare(
      "INSERT INTO leads (id, name, email, message) VALUES (1, 'Lead One', 'lead@test.example', 'Need a quote')",
    ).run();
    insertLegacyNote(db, { leadId: 1, authorId: 1, body: 'Called the client, waiting on budget.' });

    applyMigrations(db, dir, ['003_notes_content.sql']);
    assert.equal(db.prepare('SELECT content FROM notes WHERE id = 1').get().content, null);

    const ran = applyMigrations(db, dir, [MIGRATION_004]);
    assert.deepEqual(ran, [MIGRATION_004]);

    const note = db.prepare('SELECT id, body, content FROM notes WHERE id = 1').get();
    assert.equal(note.body, 'Called the client, waiting on budget.');
    assert.equal(note.content, 'Called the client, waiting on budget.');
  });
});

test('migration 004 preserves multiple existing notes and original body values', () => {
  withTempMigrations((dir) => {
    const db = openDb(':memory:');
    applyMigrations(db, dir, ['001_init.sql', '002_notes.sql']);

    db.prepare(
      "INSERT INTO users (id, name, email, role, team) VALUES (1, 'Asha Rao', 'asha@test.example', 'admin', 'sales')",
    ).run();
    db.prepare(
      "INSERT INTO leads (id, name, email, message) VALUES (1, 'Lead One', 'lead@test.example', 'Need a quote')",
    ).run();
    db.prepare(
      "INSERT INTO leads (id, name, email, message) VALUES (2, 'Lead Two', 'two@test.example', 'Need a callback')",
    ).run();

    insertLegacyNote(db, { leadId: 1, authorId: 1, body: 'First follow-up' });
    insertLegacyNote(db, { leadId: 1, authorId: 1, body: 'Second follow-up' });
    insertLegacyNote(db, { leadId: 2, authorId: 1, body: 'Accounts asked for the invoice' });

    applyMigrations(db, dir, ['003_notes_content.sql']);
    const after003 = db.prepare('SELECT id, body, content FROM notes ORDER BY id').all();
    assert.equal(after003.length, 3);
    for (const note of after003) {
      assert.equal(note.content, null);
      assert.ok(note.body.length > 0);
    }

    applyMigrations(db, dir, [MIGRATION_004]);

    const notes = db.prepare('SELECT id, lead_id, body, content FROM notes ORDER BY id').all();
    assert.equal(notes.length, 3);
    assert.deepEqual(
      notes.map((n) => ({ id: n.id, lead_id: n.lead_id, body: n.body, content: n.content })),
      [
        { id: 1, lead_id: 1, body: 'First follow-up', content: 'First follow-up' },
        { id: 2, lead_id: 1, body: 'Second follow-up', content: 'Second follow-up' },
        { id: 3, lead_id: 2, body: 'Accounts asked for the invoice', content: 'Accounts asked for the invoice' },
      ],
    );
  });
});

test('migration 004 succeeds on an empty database', () => {
  withTempMigrations((dir) => {
    const db = openDb(':memory:');
    const ran = applyMigrations(db, dir, [
      '001_init.sql',
      '002_notes.sql',
      '003_notes_content.sql',
      MIGRATION_004,
    ]);

    assert.deepEqual(ran, ['001_init.sql', '002_notes.sql', '003_notes_content.sql', MIGRATION_004]);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM notes').get().n, 0);
    assert.deepEqual(
      db.prepare('SELECT name FROM schema_migrations ORDER BY name').all().map((r) => r.name),
      ['001_init.sql', '002_notes.sql', '003_notes_content.sql', MIGRATION_004],
    );
  });
});

test('migration 004 does not overwrite valid existing content', () => {
  withTempMigrations((dir) => {
    const db = openDb(':memory:');
    applyMigrations(db, dir, ['001_init.sql', '002_notes.sql']);

    db.prepare(
      "INSERT INTO users (id, name, email, role, team) VALUES (1, 'Asha Rao', 'asha@test.example', 'admin', 'sales')",
    ).run();
    db.prepare(
      "INSERT INTO leads (id, name, email, message) VALUES (1, 'Lead One', 'lead@test.example', 'Need a quote')",
    ).run();
    insertLegacyNote(db, { leadId: 1, authorId: 1, body: 'Legacy body text' });
    insertLegacyNote(db, { leadId: 1, authorId: 1, body: 'Another legacy note' });

    applyMigrations(db, dir, ['003_notes_content.sql']);
    assert.equal(db.prepare('SELECT content FROM notes WHERE id = 1').get().content, null);
    assert.equal(db.prepare('SELECT content FROM notes WHERE id = 2').get().content, null);

    db.prepare("UPDATE notes SET content = 'Already migrated content' WHERE id = 1").run();

    applyMigrations(db, dir, [MIGRATION_004]);

    const kept = db.prepare('SELECT body, content FROM notes WHERE id = 1').get();
    assert.equal(kept.body, 'Legacy body text');
    assert.equal(kept.content, 'Already migrated content');

    const backfilled = db.prepare('SELECT body, content FROM notes WHERE id = 2').get();
    assert.equal(backfilled.body, 'Another legacy note');
    assert.equal(backfilled.content, 'Another legacy note');
  });
});

test('lead detail API shows restored note text after migration 004', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'lead-desk-migrations-'));
  const db = openDb(':memory:');

  try {
    applyMigrations(db, dir, ['001_init.sql', '002_notes.sql']);
    db.prepare(
      "INSERT INTO users (id, name, email, role, team) VALUES (1, 'Asha Rao', 'asha@test.example', 'admin', 'sales')",
    ).run();
    db.prepare(
      "INSERT INTO leads (id, name, email, message) VALUES (1, 'Lead One', 'lead@test.example', 'Need a quote')",
    ).run();
    insertLegacyNote(db, { leadId: 1, authorId: 1, body: 'Called the client, waiting on budget.' });

    applyMigrations(db, dir, ['003_notes_content.sql']);

    const app = createApp({ db });
    const server = await new Promise((resolve) => {
      const s = app.listen(0, () => resolve(s));
    });

    try {
      const before = await fetch(`http://127.0.0.1:${server.address().port}/api/leads/1`, {
        headers: { 'x-user-id': '1' },
      });
      const beforeLead = await before.json();
      assert.equal(before.status, 200);
      assert.equal(beforeLead.notes.length, 1);
      assert.equal(beforeLead.notes[0].text, null);

      applyMigrations(db, dir, [MIGRATION_004]);

      const after = await fetch(`http://127.0.0.1:${server.address().port}/api/leads/1`, {
        headers: { 'x-user-id': '1' },
      });
      const afterLead = await after.json();
      assert.equal(after.status, 200);
      assert.equal(afterLead.notes.length, 1);
      assert.equal(afterLead.notes[0].text, 'Called the client, waiting on budget.');
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('newly inserted notes remain readable after migrations 001 through 004', async () => {
  const t = await startTestServer();
  addUser(t.db, { id: 1, role: 'admin', team: 'sales' });

  const created = await t.request('/api/leads', {
    method: 'POST',
    body: { name: 'New Lead', email: 'new@mail.example', message: 'Hello' },
  });
  assert.equal(created.status, 201);

  const note = await t.request(`/api/leads/${created.body.id}/notes`, {
    method: 'POST',
    userId: 1,
    body: { text: 'Fresh note after migration 004' },
  });
  assert.equal(note.status, 201);

  const lead = await t.request(`/api/leads/${created.body.id}`, { userId: 1 });
  assert.equal(lead.status, 200);
  assert.equal(lead.body.notes.length, 1);
  assert.equal(lead.body.notes[0].text, 'Fresh note after migration 004');

  const stored = t.db.prepare('SELECT body, content FROM notes WHERE id = ?').get(note.body.id);
  assert.equal(stored.body, 'Fresh note after migration 004');
  assert.equal(stored.content, 'Fresh note after migration 004');

  await t.close();
});
