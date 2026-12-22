import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer, addUser } from './helpers.js';
import { digestWindow } from '../server/lib/digest.js';
import { runDigest } from '../server/lib/digest.js';
import { migrate } from '../server/db.js';
import { mkdtempSync, rmSync, copyFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDb } from '../server/db.js';

test('health check responds', async () => {
  const t = await startTestServer();
  const res = await t.request('/api/health');
  assert.equal(res.status, 200);
  assert.deepEqual(res.body, { ok: true });
  await t.close();
});

test('enquiry form creates a lead and sends a thank-you email', async () => {
  const t = await startTestServer();
  const res = await t.request('/api/leads', {
    method: 'POST',
    body: { name: 'Test Person', email: 'test@mail.example', message: 'Hello' },
  });
  assert.equal(res.status, 201);
  assert.equal(t.db.prepare('SELECT COUNT(*) AS n FROM leads').get().n, 1);
  assert.equal(t.db.prepare('SELECT COUNT(*) AS n FROM outbox').get().n, 1);
  await t.close();
});

test('duplicate enquiry submissions create only one lead and one thank-you email', async () => {
  const t = await startTestServer();

  const body = {
    name: 'Test Person',
    email: 'test@mail.example',
    message: 'Hello',
    submission_id: 'duplicate-test-123',
  };

  await Promise.all([
    t.request('/api/leads', { method: 'POST', body }),
    t.request('/api/leads', { method: 'POST', body }),
  ]);

  assert.equal(t.db.prepare('SELECT COUNT(*) AS n FROM leads').get().n, 1);
  assert.equal(t.db.prepare('SELECT COUNT(*) AS n FROM outbox').get().n, 1);

  await t.close();
});

test('enquiry form rejects a missing email', async () => {
  const t = await startTestServer();
  const res = await t.request('/api/leads', { method: 'POST', body: { name: 'A', message: 'Hi' } });
  assert.equal(res.status, 400);
  await t.close();
});

test('admin can list leads', async () => {
  const t = await startTestServer();
  addUser(t.db, { id: 1, role: 'admin', team: 'sales' });
  await t.request('/api/leads', { method: 'POST', body: { name: 'A', email: 'a@mail.example', message: 'Hi' } });
  const res = await t.request('/api/leads', { userId: 1 });
  assert.equal(res.status, 200);
  assert.equal(res.body.length, 1);
  await t.close();
});

test('leads list includes owner names and note counts', async () => {
  const t = await startTestServer();

  addUser(t.db, { id: 1, role: 'admin', team: 'sales' });
  addUser(t.db, { id: 2, role: 'member', team: 'sales' });

  const lead = t.db.prepare(`
    INSERT INTO leads (name, email, message, team, owner_id)
    VALUES (?, ?, ?, ?, ?)
  `).run('Test Lead', 'lead@test.com', 'Hello', 'sales', 2);

  t.db.prepare(`
    INSERT INTO notes (lead_id, author_id, body, content)
    VALUES (?, ?, ?, ?)
  `).run(lead.lastInsertRowid, 1, 'First note', 'First note');

  const res = await t.request('/api/leads', { userId: 1 });

  assert.equal(res.status, 200);
  assert.equal(res.body.length, 1);
  assert.equal(res.body[0].owner_name, 'User 2');
  assert.equal(res.body[0].notes_count, 1);

  await t.close();
});

test('manager can only list leads from their own team', async () => {
  const t = await startTestServer();

  addUser(t.db, { id: 2, role: 'manager', team: 'sales' });

  const insertLead = t.db.prepare(`
    INSERT INTO leads (name, email, message, team)
    VALUES (?, ?, ?, ?)
  `);

  insertLead.run('Sales Lead', 'sales@test.com', 'Sales enquiry', 'sales');
  insertLead.run('Accounts Lead', 'accounts@test.com', 'Accounts enquiry', 'accounts');

  const res = await t.request('/api/leads', { userId: 2 });

  assert.equal(res.status, 200);
  assert.equal(res.body.length, 1);
  assert.equal(res.body[0].name, 'Sales Lead');

  await t.close();
});

test('manager cannot access a lead from another team by ID', async () => {
  const t = await startTestServer();

  addUser(t.db, { id: 2, role: 'manager', team: 'sales' });

  const result = t.db.prepare(`
    INSERT INTO leads (name, email, message, team)
    VALUES (?, ?, ?, ?)
  `).run('Accounts Lead', 'accounts@test.com', 'Private enquiry', 'accounts');

  const res = await t.request(`/api/leads/${result.lastInsertRowid}`, {
    userId: 2,
  });

  assert.equal(res.status, 404);
  assert.equal(res.body.error, 'Lead not found');

  await t.close();
});

test('manager cannot add notes to a lead from another team', async () => {
  const t = await startTestServer();

  addUser(t.db, { id: 2, role: 'manager', team: 'sales' });

  const result = t.db.prepare(`
    INSERT INTO leads (name, email, message, team)
    VALUES (?, ?, ?, ?)
  `).run('Accounts Lead', 'accounts@test.com', 'Private enquiry', 'accounts');

  const res = await t.request(`/api/leads/${result.lastInsertRowid}/notes`, {
    method: 'POST',
    userId: 2,
    body: { text: 'Unauthorized note' },
  });

  assert.equal(res.status, 404);

  const noteCount = t.db
    .prepare('SELECT COUNT(*) AS count FROM notes WHERE lead_id = ?')
    .get(result.lastInsertRowid).count;

  assert.equal(noteCount, 0);

  await t.close();
});

test('stats includes leads already in the database today', async () => {
  const fixedNow = new Date('2026-12-22T10:00:00.000Z');
  const t = await startTestServer({ clock: () => fixedNow });

  const insertLead = t.db.prepare(`
    INSERT INTO leads (name, email, message, created_at)
    VALUES (?, ?, ?, ?)
  `);

  insertLead.run('A', 'a@test.com', 'Hello', '2026-12-22T08:00:00.000Z');
  insertLead.run('B', 'b@test.com', 'Hello', '2026-12-22T09:00:00.000Z');

  const res = await t.request('/api/stats');

  assert.deepEqual(res.body, { leadsToday: 2 });

  await t.close();
});

test('stats counts only leads created today in IST', async () => {
  const fixedNow = new Date('2026-12-22T10:00:00.000Z');
  const t = await startTestServer({ clock: () => fixedNow });

  const insertLead = t.db.prepare(`
    INSERT INTO leads (name, email, message, created_at)
    VALUES (?, ?, ?, ?)
  `);

  // Yesterday in IST
  insertLead.run('Yesterday', 'y@test.com', 'Hello', '2026-12-21T18:29:59.000Z');

  // Today in IST
  insertLead.run('Today', 't@test.com', 'Hello', '2026-12-21T18:30:00.000Z');

  // Future in IST
  insertLead.run('Future', 'f@test.com', 'Hello', '2026-12-22T10:00:01.000Z');

  const res = await t.request('/api/stats');

  assert.deepEqual(res.body, { leadsToday: 1 });

  await t.close();
});

test('digest window uses IST boundaries even when server timezone is UTC', () => {
  const now = new Date('2026-12-22T04:00:00.000Z');

  const { ymd, start, end } = digestWindow(now);

  assert.equal(ymd, '2026-12-21');
  assert.equal(start.toISOString(), '2026-12-20T18:30:00.000Z');
  assert.equal(end.toISOString(), '2026-12-21T18:29:59.999Z');
});

test('digest includes leads across the full IST day', async () => {
  const t = await startTestServer();

  const insertLead = t.db.prepare(`
    INSERT INTO leads (name, email, message, team, created_at)
    VALUES (?, ?, ?, ?, ?)
  `);

  // 21 Dec, 12:01 AM IST
  insertLead.run(
    'Early Morning Lead',
    'early@test.com',
    'Hello',
    'sales',
    '2026-12-20T18:31:00.000Z'
  );

  // 21 Dec, 11:59:59 PM IST
  insertLead.run(
    'Late Night Lead',
    'late@test.com',
    'Hello',
    'sales',
    '2026-12-21T18:29:59.999Z'
  );

  // Scheduler runs at 9 AM IST on 22 Dec
  const fixedNow = new Date('2026-12-22T03:30:00.000Z');

  let sentMessage;

  const mailer = {
    send: async (message) => {
      sentMessage = message;
    },
  };

  const result = await runDigest(t.db, mailer, fixedNow);

  assert.equal(result.date, '2026-12-21');
  assert.equal(result.count, 2);

  const leadNames = result.leads.map((lead) => lead.name);

  assert.ok(leadNames.includes('Early Morning Lead'));
  assert.ok(leadNames.includes('Late Night Lead'));

  assert.match(sentMessage.body, /Early Morning Lead/);
  assert.match(sentMessage.body, /Late Night Lead/);
  await t.close();
});

test('notes migration preserves existing note content', () => {
  const migrationDir = mkdtempSync(join(tmpdir(), 'lead-desk-migrations-'));
  const migrationsPath = new URL('../server/migrations/', import.meta.url);

  try {
    for (const file of ['001_init.sql', '002_notes.sql']) {
      copyFileSync(new URL(file, migrationsPath), join(migrationDir, file));
    }

    const db = openDb(':memory:');
    migrate(db, migrationDir);

    addUser(db, { id: 1, role: 'admin', team: 'sales' });

    const lead = db.prepare(`
      INSERT INTO leads (name, email, message)
      VALUES (?, ?, ?)
    `).run('Test Lead', 'lead@test.com', 'Hello');

    db.prepare(`
      INSERT INTO notes (lead_id, author_id, body)
      VALUES (?, ?, ?)
    `).run(lead.lastInsertRowid, 1, 'Original note before migration');

    copyFileSync(
      new URL('003_notes_content.sql', migrationsPath),
      join(migrationDir, '003_notes_content.sql'),
    );

    migrate(db, migrationDir);

    copyFileSync(
      new URL('004_backfill_note_content.sql', migrationsPath),
      join(migrationDir, '004_backfill_note_content.sql'),
    );

    migrate(db, migrationDir);

    const note = db.prepare('SELECT body, content FROM notes WHERE id = 1').get();

    assert.equal(note.content, 'Original note before migration');

    db.close();
  } finally {
    rmSync(migrationDir, { recursive: true, force: true });
  }
});

test('submission ID migration preserves existing leads and prevents duplicates', () => {
  const migrationDir = mkdtempSync(join(tmpdir(), 'lead-desk-migrations-'));
  const migrationsPath = new URL('../server/migrations/', import.meta.url);

  try {
    for (const file of ['001_init.sql', '002_notes.sql']) {
      copyFileSync(new URL(file, migrationsPath), join(migrationDir, file));
    }

    const db = openDb(':memory:');
    migrate(db, migrationDir);

    addUser(db, { id: 1, role: 'admin', team: 'sales' });

    const insertLead = db.prepare(`
      INSERT INTO leads (name, email, message, submission_id)
      VALUES (?, ?, ?, ?)
    `);

    insertLead.run('Lead One', 'one@test.com', 'Hello', 'same-id');
    const second = insertLead.run('Lead Two', 'two@test.com', 'Hello', 'same-id');

    db.prepare(`
      INSERT INTO notes (lead_id, author_id, body)
      VALUES (?, ?, ?)
    `).run(second.lastInsertRowid, 1, 'Existing note');

    copyFileSync(
      new URL('005_unique_submission_id.sql', migrationsPath),
      join(migrationDir, '005_unique_submission_id.sql'),
    );

    migrate(db, migrationDir);

    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM leads').get().n, 2);

    const leads = db.prepare('SELECT id, submission_id FROM leads ORDER BY id').all();

    assert.equal(leads[0].submission_id, 'same-id');
    assert.equal(leads[1].submission_id, null);

    assert.equal(
      db.prepare('SELECT COUNT(*) AS n FROM notes WHERE lead_id = ?').get(second.lastInsertRowid).n,
      1,
    );

    assert.throws(() => {
      insertLead.run('Lead Three', 'three@test.com', 'Hello', 'same-id');
    });

    db.close();
  } finally {
    rmSync(migrationDir, { recursive: true, force: true });
  }
});
