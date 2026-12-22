import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDb } from '../server/db.js';
import { createApp } from '../server/app.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

test('fresh seed notes populate body and content and are visible through the lead detail API', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'lead-desk-seed-'));
  const dbPath = join(dir, 'lead-desk.db');
  let db;
  let server;

  try {
    const seeded = spawnSync(process.execPath, [join(ROOT, 'server', 'seed.js')], {
      cwd: ROOT,
      env: { ...process.env, DB_PATH: dbPath },
      encoding: 'utf8',
    });
    assert.equal(seeded.status, 0, seeded.stderr || seeded.stdout);

    db = openDb(dbPath);
    const notes = db.prepare('SELECT id, lead_id, body, content FROM notes ORDER BY id').all();
    assert.ok(notes.length > 0, 'seed should create notes');

    for (const note of notes) {
      assert.equal(typeof note.body, 'string');
      assert.ok(note.body.length > 0);
      assert.equal(note.content, note.body);
    }

    const sample = notes[0];
    const app = createApp({ db });
    server = await new Promise((resolve) => {
      const s = app.listen(0, () => resolve(s));
    });

    const res = await fetch(`http://127.0.0.1:${server.address().port}/api/leads/${sample.lead_id}`, {
      headers: { 'x-user-id': '1' },
    });
    const lead = await res.json();
    assert.equal(res.status, 200);
    const apiNote = lead.notes.find((n) => n.id === sample.id);
    assert.ok(apiNote, 'seeded note should appear on the lead detail API');
    assert.equal(apiNote.text, sample.body);
  } finally {
    if (server) await new Promise((resolve) => server.close(resolve));
    if (db) db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
