import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer, addUser } from './helpers.js';

function instrumentQueries(db) {
  const original = db.prepare.bind(db);
  const state = { count: 0, statements: [] };
  db.prepare = (sql) => {
    state.count += 1;
    state.statements.push(String(sql));
    return original(sql);
  };
  return state;
}

function insertLead(db, { name, team = 'sales', ownerId = null, createdAt }) {
  const result = db
    .prepare('INSERT INTO leads (name, email, phone, message, team, owner_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(name, `${name}@mail.example`, '9800000000', `Message for ${name}`, team, ownerId, createdAt);
  return Number(result.lastInsertRowid);
}

function insertNote(db, { leadId, authorId, createdAt }) {
  db.prepare('INSERT INTO notes (lead_id, author_id, body, content, created_at) VALUES (?, ?, ?, ?, ?)').run(
    leadId,
    authorId,
    'Follow-up',
    'Follow-up',
    createdAt,
  );
}

function expectedVisibleLeads(db, user) {
  const leads = db.prepare('SELECT * FROM leads ORDER BY created_at DESC').all();
  return leads
    .filter((lead) => {
      if (user.role === 'admin' || user.role === 'manager') return true;
      return lead.team === user.team && (lead.owner_id === user.id || lead.owner_id == null);
    })
    .map((lead) => {
      const owner = lead.owner_id ? db.prepare('SELECT name FROM users WHERE id = ?').get(lead.owner_id) : null;
      const { count } = db.prepare('SELECT COUNT(*) AS count FROM notes WHERE lead_id = ?').get(lead.id);
      return { ...lead, owner_name: owner?.name ?? null, notes_count: count };
    });
}

function seedUsers(db) {
  addUser(db, { id: 1, role: 'admin', team: 'sales' });
  addUser(db, { id: 2, role: 'manager', team: 'sales' });
  addUser(db, { id: 3, role: 'manager', team: 'accounts' });
  addUser(db, { id: 4, role: 'member', team: 'sales' });
  addUser(db, { id: 5, role: 'member', team: 'accounts' });
}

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

test('empty leads list returns an empty array', async () => {
  const t = await startTestServer();
  try {
    addUser(t.db, { id: 1, role: 'admin', team: 'sales' });
    const res = await t.request('/api/leads', { userId: 1 });
    assert.equal(res.status, 200);
    assert.deepEqual(res.body, []);
  } finally {
    await t.close();
  }
});

test('leads list returns owner names, note counts, original fields, and created_at DESC order', async () => {
  const t = await startTestServer();
  try {
    seedUsers(t.db);
    const older = insertLead(t.db, {
      name: 'older-assigned',
      team: 'sales',
      ownerId: 2,
      createdAt: '2026-12-21T10:00:00.000Z',
    });
    const newerUnassigned = insertLead(t.db, {
      name: 'newer-unassigned',
      team: 'sales',
      ownerId: null,
      createdAt: '2026-12-22T10:00:00.000Z',
    });
    const withNotes = insertLead(t.db, {
      name: 'with-notes',
      team: 'accounts',
      ownerId: 3,
      createdAt: '2026-12-21T12:00:00.000Z',
    });
    insertNote(t.db, { leadId: withNotes, authorId: 3, createdAt: '2026-12-21T12:05:00.000Z' });
    insertNote(t.db, { leadId: older, authorId: 2, createdAt: '2026-12-21T10:05:00.000Z' });
    insertNote(t.db, { leadId: older, authorId: 2, createdAt: '2026-12-21T10:06:00.000Z' });

    const res = await t.request('/api/leads', { userId: 1 });
    assert.equal(res.status, 200);
    assert.equal(res.body.length, 3);
    assert.deepEqual(
      res.body.map((lead) => lead.name),
      ['newer-unassigned', 'with-notes', 'older-assigned'],
    );

    const unassigned = res.body.find((lead) => lead.id === newerUnassigned);
    assert.equal(unassigned.owner_name, null);
    assert.equal(unassigned.notes_count, 0);
    assert.equal(unassigned.email, 'newer-unassigned@mail.example');
    assert.equal(unassigned.phone, '9800000000');
    assert.equal(unassigned.message, 'Message for newer-unassigned');
    assert.equal(unassigned.team, 'sales');
    assert.equal(unassigned.owner_id, null);
    assert.equal(unassigned.created_at, '2026-12-22T10:00:00.000Z');

    const assigned = res.body.find((lead) => lead.id === older);
    assert.equal(assigned.owner_name, 'User 2');
    assert.equal(assigned.notes_count, 2);

    const noted = res.body.find((lead) => lead.id === withNotes);
    assert.equal(noted.owner_name, 'User 3');
    assert.equal(noted.notes_count, 1);

    const expected = expectedVisibleLeads(t.db, { id: 1, role: 'admin', team: 'sales' });
    assert.deepEqual(res.body, expected);
  } finally {
    await t.close();
  }
});

test('admin, manager, and member lead visibility stays the same', async () => {
  const t = await startTestServer();
  try {
    seedUsers(t.db);
    insertLead(t.db, { name: 'sales-ravi', team: 'sales', ownerId: 2, createdAt: '2026-12-22T01:00:00.000Z' });
    insertLead(t.db, { name: 'sales-kabir', team: 'sales', ownerId: 4, createdAt: '2026-12-22T02:00:00.000Z' });
    insertLead(t.db, { name: 'sales-open', team: 'sales', ownerId: null, createdAt: '2026-12-22T03:00:00.000Z' });
    insertLead(t.db, { name: 'accounts-meera', team: 'accounts', ownerId: 3, createdAt: '2026-12-22T04:00:00.000Z' });
    insertLead(t.db, { name: 'accounts-neha', team: 'accounts', ownerId: 5, createdAt: '2026-12-22T05:00:00.000Z' });
    insertLead(t.db, { name: 'accounts-open', team: 'accounts', ownerId: null, createdAt: '2026-12-22T06:00:00.000Z' });

    const admin = await t.request('/api/leads', { userId: 1 });
    const manager = await t.request('/api/leads', { userId: 2 });
    const member = await t.request('/api/leads', { userId: 4 });

    assert.deepEqual(
      admin.body.map((lead) => lead.name),
      ['accounts-open', 'accounts-neha', 'accounts-meera', 'sales-open', 'sales-kabir', 'sales-ravi'],
    );
    assert.deepEqual(
      manager.body.map((lead) => lead.name),
      admin.body.map((lead) => lead.name),
    );
    assert.deepEqual(
      member.body.map((lead) => lead.name),
      ['sales-open', 'sales-kabir'],
    );

    assert.deepEqual(admin.body, expectedVisibleLeads(t.db, { id: 1, role: 'admin', team: 'sales' }));
    assert.deepEqual(manager.body, expectedVisibleLeads(t.db, { id: 2, role: 'manager', team: 'sales' }));
    assert.deepEqual(member.body, expectedVisibleLeads(t.db, { id: 4, role: 'member', team: 'sales' }));
  } finally {
    await t.close();
  }
});

for (const leadCount of [50, 100, 200]) {
  test(`GET /api/leads query count stays constant for ${leadCount} leads`, async () => {
    const t = await startTestServer();
    try {
      seedUsers(t.db);
      for (let i = 0; i < leadCount; i++) {
        const ownerId = i % 3 === 2 ? null : i % 2 === 0 ? 2 : 4;
        const leadId = insertLead(t.db, {
          name: `lead-${i}`,
          team: 'sales',
          ownerId,
          createdAt: new Date(Date.UTC(2026, 11, 22, 0, i)).toISOString(),
        });
        for (let n = 0; n < i % 3; n++) {
          insertNote(t.db, { leadId, authorId: 2, createdAt: new Date(Date.UTC(2026, 11, 22, 1, i, n)).toISOString() });
        }
      }

      const expected = expectedVisibleLeads(t.db, { id: 1, role: 'admin', team: 'sales' });
      const queries = instrumentQueries(t.db);
      const res = await t.request('/api/leads', { userId: 1 });
      const requestQueryCount = queries.count;

      assert.equal(res.status, 200);
      assert.equal(res.body.length, leadCount);
      assert.deepEqual(res.body, expected);
      assert.equal(requestQueryCount, 2, queries.statements.join('\n'));
      assert.ok(requestQueryCount < leadCount);
    } finally {
      await t.close();
    }
  });
}
