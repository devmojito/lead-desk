import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, copyFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDb, migrate } from '../server/db.js';

const MIGRATIONS = join(dirname(fileURLToPath(import.meta.url)), '..', 'server', 'migrations');

test('migration 006 keeps duplicate leads and uniquifies non-null submission IDs', () => {
  const dir = mkdtempSync(join(tmpdir(), 'lead-desk-006-'));
  const partial = join(dir, 'partial');
  const full = join(dir, 'full');
  mkdirSync(partial);
  mkdirSync(full);

  try {
    for (const file of [
      '001_init.sql',
      '002_notes.sql',
      '003_notes_content.sql',
      '004_fix_notes_content.sql',
      '005_leads_list_indexes.sql',
    ]) {
      copyFileSync(join(MIGRATIONS, file), join(partial, file));
      copyFileSync(join(MIGRATIONS, file), join(full, file));
    }
    copyFileSync(join(MIGRATIONS, '006_unique_submission_id.sql'), join(full, '006_unique_submission_id.sql'));

    const db = openDb(join(dir, 'migrate.db'));
    migrate(db, partial);
    db.prepare(
      'INSERT INTO leads (name, email, message, submission_id) VALUES (?, ?, ?, ?), (?, ?, ?, ?), (?, ?, ?, ?)',
    ).run(
      'Original',
      'original@mail.example',
      'First copy',
      'dup-id',
      'Duplicate',
      'duplicate@mail.example',
      'Second copy',
      'dup-id',
      'Legacy',
      'legacy@mail.example',
      'No submission id',
      null,
    );

    const ran = migrate(db, full);
    assert.deepEqual(ran, ['006_unique_submission_id.sql']);

    const leads = db.prepare('SELECT id, name, submission_id FROM leads ORDER BY id').all();
    assert.equal(leads.length, 3);
    assert.equal(leads[0].submission_id, 'dup-id');
    assert.equal(leads[1].submission_id, null);
    assert.equal(leads[2].submission_id, null);

    db.prepare('INSERT INTO leads (name, email, message, submission_id) VALUES (?, ?, ?, ?)').run(
      'Another legacy',
      'legacy2@mail.example',
      'Still no submission id',
      null,
    );
    assert.throws(
      () =>
        db.prepare('INSERT INTO leads (name, email, message, submission_id) VALUES (?, ?, ?, ?)').run(
          'Blocked',
          'blocked@mail.example',
          'Same submission id',
          'dup-id',
        ),
      /UNIQUE constraint failed/,
    );
    db.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
