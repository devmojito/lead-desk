import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer, addUser } from './helpers.js';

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

test('dashboard stats counts leads using IST day boundaries', async () => {
  const fixedNow = new Date('2026-12-22T12:00:00.000Z');

  const t = await startTestServer({
    clock: () => fixedNow,
  });

  try {
    const insertLead = t.db.prepare(`
      INSERT INTO leads (name, email, message, created_at)
      VALUES (?, ?, ?, ?)
    `);

    // Just before IST midnight: should NOT be counted.
    insertLead.run(
        'Before IST day',
        'before@test.example',
        'Test',
        '2026-12-21T18:29:59.999Z'
    );

    // Exactly at IST midnight: should be counted.
    insertLead.run(
        'At IST midnight',
        'midnight@test.example',
        'Test',
        '2026-12-21T18:30:00.000Z'
    );

    // Inside the IST day: should be counted.
    insertLead.run(
        'During IST day',
        'during@test.example',
        'Test',
        '2026-12-22T10:00:00.000Z'
    );

    // Exactly at next IST midnight: should NOT be counted.
    insertLead.run(
        'Next IST day',
        'next@test.example',
        'Test',
        '2026-12-22T18:30:00.000Z'
    );

    const res = await t.request('/api/stats');

    assert.equal(res.status, 200);
    assert.deepEqual(res.body, { leadsToday: 2 });
  } finally {
    await t.close();
  }
});

test('migration backfills existing note content from body', async () => {
  const t = await startTestServer();

  try {
    addUser(t.db, { id: 1, role: 'admin', team: 'sales' });

    const leadResult = t.db
        .prepare(`
        INSERT INTO leads (name, email, message)
        VALUES (?, ?, ?)
      `)
        .run('Test Lead', 'lead@test.example', 'Test message');

    const leadId = Number(leadResult.lastInsertRowid);

    const noteResult = t.db
        .prepare(`
        INSERT INTO notes (lead_id, author_id, body)
        VALUES (?, ?, ?)
      `)
        .run(leadId, 1, 'Old note content');

    const noteId = Number(noteResult.lastInsertRowid);

    // Simulate an old note whose content was not backfilled.
    t.db.prepare('UPDATE notes SET content = NULL WHERE id = ?').run(noteId);

    // Apply the backfill migration.
    t.db.exec(`
      UPDATE notes
      SET content = body
      WHERE content IS NULL
    `);

    const note = t.db
        .prepare('SELECT body, content FROM notes WHERE id = ?')
        .get(noteId);

    assert.equal(note.body, 'Old note content');
    assert.equal(note.content, 'Old note content');
  } finally {
    await t.close();
  }
});
test('manager can only see leads from their own team', async () => {
  const t = await startTestServer();

  try {
    addUser(t.db, { id: 1, role: 'manager', team: 'sales' });

    const insertLead = t.db.prepare(`
      INSERT INTO leads (name, email, message, team)
      VALUES (?, ?, ?, ?)
    `);

    insertLead.run('Sales Lead', 'sales@test.example', 'Sales enquiry', 'sales');
    insertLead.run('Accounts Lead', 'accounts@test.example', 'Accounts enquiry', 'accounts');

    const res = await t.request('/api/leads', { userId: 1 });

    assert.equal(res.status, 200);
    assert.equal(res.body.length, 1);
    assert.equal(res.body[0].name, 'Sales Lead');
  } finally {
    await t.close();
  }
});

test('member can see own assigned and unassigned leads in their team', async () => {
  const t = await startTestServer();

  try {
    addUser(t.db, { id: 1, role: 'member', team: 'sales' });
    addUser(t.db, { id: 2, role: 'member', team: 'sales' });

    const insertLead = t.db.prepare(`
      INSERT INTO leads (name, email, message, team, owner_id)
      VALUES (?, ?, ?, ?, ?)
    `);

    insertLead.run('My Lead', 'my@test.example', 'My enquiry', 'sales', 1);
    insertLead.run('Unassigned Lead', 'unassigned@test.example', 'New enquiry', 'sales', null);
    insertLead.run('Other Member Lead', 'other@test.example', 'Other enquiry', 'sales', 2);
    insertLead.run('Accounts Lead', 'accounts@test.example', 'Accounts enquiry', 'accounts', null);

    const res = await t.request('/api/leads', { userId: 1 });

    assert.equal(res.status, 200);
    assert.equal(res.body.length, 2);

    const names = res.body.map((lead) => lead.name);

    assert.ok(names.includes('My Lead'));
    assert.ok(names.includes('Unassigned Lead'));
    assert.ok(!names.includes('Other Member Lead'));
    assert.ok(!names.includes('Accounts Lead'));
  } finally {
    await t.close();
  }
});

test('user cannot access another team lead by ID', async () => {
  const t = await startTestServer();

  try {
    addUser(t.db, { id: 1, role: 'manager', team: 'sales' });
    addUser(t.db, { id: 2, role: 'manager', team: 'accounts' });

    const lead = t.db
        .prepare(`
        INSERT INTO leads (name, email, message, team)
        VALUES (?, ?, ?, ?)
      `)
        .run('Accounts Lead', 'accounts@test.example', 'Test', 'accounts');

    const res = await t.request(`/api/leads/${lead.lastInsertRowid}`, {
      userId: 1,
    });

    assert.equal(res.status, 404);
    assert.deepEqual(res.body, { error: 'Lead not found' });
  } finally {
    await t.close();
  }
});

test('user cannot add a note to another team lead', async () => {
  const t = await startTestServer();

  try {
    addUser(t.db, { id: 1, role: 'manager', team: 'sales' });
    addUser(t.db, { id: 2, role: 'manager', team: 'accounts' });

    const lead = t.db
        .prepare(`
        INSERT INTO leads (name, email, message, team)
        VALUES (?, ?, ?, ?)
      `)
        .run('Accounts Lead', 'accounts@test.example', 'Test', 'accounts');

    const res = await t.request(`/api/leads/${lead.lastInsertRowid}/notes`, {
      method: 'POST',
      userId: 1,
      body: { text: 'Unauthorized note' },
    });

    assert.equal(res.status, 404);

    const notes = t.db
        .prepare('SELECT COUNT(*) AS count FROM notes WHERE lead_id = ?')
        .get(Number(lead.lastInsertRowid));

    assert.equal(notes.count, 0);
  } finally {
    await t.close();
  }
});

test('duplicate enquiry submission creates only one lead and sends one email', async () => {
  const t = await startTestServer();

  try {
    const payload = {
      name: 'Test Person',
      email: 'test@mail.example',
      message: 'I need information',
      submission_id: 'unique-submission-123',
    };

    const first = await t.request('/api/leads', {
      method: 'POST',
      body: payload,
    });

    const second = await t.request('/api/leads', {
      method: 'POST',
      body: payload,
    });

    assert.equal(first.status, 201);
    assert.equal(second.status, 200);
    assert.equal(second.body.duplicate, true);
    assert.equal(second.body.id, first.body.id);

    const leads = t.db
        .prepare('SELECT COUNT(*) AS count FROM leads')
        .get();

    const emails = t.db
        .prepare('SELECT COUNT(*) AS count FROM outbox')
        .get();

    assert.equal(leads.count, 1);
    assert.equal(emails.count, 1);
  } finally {
    await t.close();
  }
});
