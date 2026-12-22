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

function canSeeLead(user, lead) {
  if (user.role === 'admin') return true;
  if (lead.team !== user.team) return false;
  if (user.role === 'manager') return true;
  return lead.owner_id === user.id || lead.owner_id == null;
}

function expectedVisibleLeads(db, user) {
  const leads = db.prepare('SELECT * FROM leads ORDER BY created_at DESC').all();
  return leads
    .filter((lead) => canSeeLead(user, lead))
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

function seedAccessLeads(db) {
  return {
    salesRavi: insertLead(db, { name: 'sales-ravi', team: 'sales', ownerId: 2, createdAt: '2026-12-22T01:00:00.000Z' }),
    salesKabir: insertLead(db, { name: 'sales-kabir', team: 'sales', ownerId: 4, createdAt: '2026-12-22T02:00:00.000Z' }),
    salesOpen: insertLead(db, { name: 'sales-open', team: 'sales', ownerId: null, createdAt: '2026-12-22T03:00:00.000Z' }),
    accountsMeera: insertLead(db, {
      name: 'accounts-meera',
      team: 'accounts',
      ownerId: 3,
      createdAt: '2026-12-22T04:00:00.000Z',
    }),
    accountsNeha: insertLead(db, {
      name: 'accounts-neha',
      team: 'accounts',
      ownerId: 5,
      createdAt: '2026-12-22T05:00:00.000Z',
    }),
    accountsOpen: insertLead(db, {
      name: 'accounts-open',
      team: 'accounts',
      ownerId: null,
      createdAt: '2026-12-22T06:00:00.000Z',
    }),
  };
}

const ACCESS_USERS = [
  { id: 1, role: 'admin', team: 'sales', name: 'Asha' },
  { id: 2, role: 'manager', team: 'sales', name: 'Ravi' },
  { id: 3, role: 'manager', team: 'accounts', name: 'Meera' },
  { id: 4, role: 'member', team: 'sales', name: 'Kabir' },
  { id: 5, role: 'member', team: 'accounts', name: 'Neha' },
];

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

test('duplicate enquiry submissions create only one lead and one thank-you email', async () => {
  const t = await startTestServer();
  try {
    const enquiry = {
      name: 'Duplicate Person',
      email: 'duplicate@mail.example',
      phone: '9800000001',
      message: 'Please call me back.',
      team: 'sales',
      submission_id: '11111111-1111-4111-8111-111111111111',
    };

    const first = await t.request('/api/leads', { method: 'POST', body: enquiry });
    const duplicate = await t.request('/api/leads', { method: 'POST', body: enquiry });

    assert.equal(first.status, 201);
    assert.equal(duplicate.status, 200);
    assert.equal(duplicate.body.id, first.body.id);
    assert.equal(t.db.prepare('SELECT COUNT(*) AS n FROM leads').get().n, 1);
    assert.equal(
      t.db.prepare("SELECT COUNT(*) AS n FROM outbox WHERE subject = 'Thanks for your enquiry'").get().n,
      1,
    );
  } finally {
    await t.close();
  }
});

test('different submission IDs create separate leads and thank-you emails', async () => {
  const t = await startTestServer();
  try {
    const first = await t.request('/api/leads', {
      method: 'POST',
      body: {
        name: 'First Person',
        email: 'first@mail.example',
        message: 'First enquiry',
        submission_id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      },
    });
    const second = await t.request('/api/leads', {
      method: 'POST',
      body: {
        name: 'Second Person',
        email: 'second@mail.example',
        message: 'Second enquiry',
        submission_id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      },
    });

    assert.equal(first.status, 201);
    assert.equal(second.status, 201);
    assert.notEqual(first.body.id, second.body.id);
    assert.equal(t.db.prepare('SELECT COUNT(*) AS n FROM leads').get().n, 2);
    assert.equal(
      t.db.prepare("SELECT COUNT(*) AS n FROM outbox WHERE subject = 'Thanks for your enquiry'").get().n,
      2,
    );
  } finally {
    await t.close();
  }
});

test('enquiry submissions without a submission ID keep legacy create behavior', async () => {
  const t = await startTestServer();
  try {
    const body = { name: 'Legacy Person', email: 'legacy@mail.example', message: 'No submission id' };
    const first = await t.request('/api/leads', { method: 'POST', body });
    const second = await t.request('/api/leads', { method: 'POST', body });

    assert.equal(first.status, 201);
    assert.equal(second.status, 201);
    assert.notEqual(first.body.id, second.body.id);
    assert.equal(t.db.prepare('SELECT COUNT(*) AS n FROM leads').get().n, 2);
    assert.equal(t.db.prepare('SELECT COUNT(*) AS n FROM leads WHERE submission_id IS NULL').get().n, 2);
    assert.equal(
      t.db.prepare("SELECT COUNT(*) AS n FROM outbox WHERE subject = 'Thanks for your enquiry'").get().n,
      2,
    );
  } finally {
    await t.close();
  }
});

test('duplicate enquiry submissions do not create additional outbox emails', async () => {
  const t = await startTestServer();
  try {
    const enquiry = {
      name: 'Outbox Person',
      email: 'outbox@mail.example',
      message: 'Please reply once.',
      submission_id: '33333333-3333-4333-8333-333333333333',
    };

    const first = await t.request('/api/leads', { method: 'POST', body: enquiry });
    assert.equal(first.status, 201);
    assert.equal(t.db.prepare('SELECT COUNT(*) AS n FROM outbox').get().n, 1);

    const duplicate = await t.request('/api/leads', { method: 'POST', body: enquiry });
    const again = await t.request('/api/leads', { method: 'POST', body: enquiry });

    assert.equal(duplicate.status, 200);
    assert.equal(again.status, 200);
    assert.equal(duplicate.body.id, first.body.id);
    assert.equal(again.body.id, first.body.id);
    assert.equal(t.db.prepare('SELECT COUNT(*) AS n FROM leads').get().n, 1);
    assert.equal(t.db.prepare('SELECT COUNT(*) AS n FROM outbox').get().n, 1);
  } finally {
    await t.close();
  }
});

test('concurrent duplicate enquiry submissions create only one lead and email', async () => {
  const t = await startTestServer();
  try {
    const enquiry = {
      name: 'Concurrent Person',
      email: 'concurrent@mail.example',
      phone: '9800000002',
      message: 'Please send pricing.',
      team: 'accounts',
      submission_id: '22222222-2222-4222-8222-222222222222',
    };

    const [first, second] = await Promise.all([
      t.request('/api/leads', { method: 'POST', body: enquiry }),
      t.request('/api/leads', { method: 'POST', body: enquiry }),
    ]);

    assert.ok(first.status === 200 || first.status === 201);
    assert.ok(second.status === 200 || second.status === 201);
    const statuses = [first.status, second.status].sort();
    assert.deepEqual(statuses, [200, 201]);
    assert.equal(first.body.id, second.body.id);
    assert.equal(t.db.prepare('SELECT COUNT(*) AS n FROM leads').get().n, 1);
    assert.equal(
      t.db.prepare("SELECT COUNT(*) AS n FROM outbox WHERE subject = 'Thanks for your enquiry'").get().n,
      1,
    );
  } finally {
    await t.close();
  }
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
    seedAccessLeads(t.db);

    const admin = await t.request('/api/leads', { userId: 1 });
    const manager = await t.request('/api/leads', { userId: 2 });
    const member = await t.request('/api/leads', { userId: 4 });

    assert.deepEqual(
      admin.body.map((lead) => lead.name),
      ['accounts-open', 'accounts-neha', 'accounts-meera', 'sales-open', 'sales-kabir', 'sales-ravi'],
    );
    assert.deepEqual(
      manager.body.map((lead) => lead.name),
      ['sales-open', 'sales-kabir', 'sales-ravi'],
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

test('list access isolates Sales and Accounts leads for all five seeded roles', async () => {
  const t = await startTestServer();
  try {
    seedUsers(t.db);
    seedAccessLeads(t.db);

    const expectedNames = {
      1: ['accounts-open', 'accounts-neha', 'accounts-meera', 'sales-open', 'sales-kabir', 'sales-ravi'],
      2: ['sales-open', 'sales-kabir', 'sales-ravi'],
      3: ['accounts-open', 'accounts-neha', 'accounts-meera'],
      4: ['sales-open', 'sales-kabir'],
      5: ['accounts-open', 'accounts-neha'],
    };

    for (const user of ACCESS_USERS) {
      const res = await t.request('/api/leads', { userId: user.id });
      assert.equal(res.status, 200, user.name);
      assert.deepEqual(
        res.body.map((lead) => lead.name),
        expectedNames[user.id],
        user.name,
      );
      assert.deepEqual(res.body, expectedVisibleLeads(t.db, user), user.name);
      if (user.role !== 'admin') {
        assert.ok(
          res.body.every((lead) => lead.team === user.team),
          `${user.name} received a lead from another team`,
        );
      }
    }
  } finally {
    await t.close();
  }
});

test('direct lead IDs cannot bypass list authorization', async () => {
  const t = await startTestServer();
  try {
    seedUsers(t.db);
    const ids = seedAccessLeads(t.db);
    const leads = [
      { id: ids.salesRavi, team: 'sales', owner_id: 2, name: 'sales-ravi' },
      { id: ids.salesKabir, team: 'sales', owner_id: 4, name: 'sales-kabir' },
      { id: ids.salesOpen, team: 'sales', owner_id: null, name: 'sales-open' },
      { id: ids.accountsMeera, team: 'accounts', owner_id: 3, name: 'accounts-meera' },
      { id: ids.accountsNeha, team: 'accounts', owner_id: 5, name: 'accounts-neha' },
      { id: ids.accountsOpen, team: 'accounts', owner_id: null, name: 'accounts-open' },
    ];

    insertNote(t.db, { leadId: ids.accountsMeera, authorId: 3, createdAt: '2026-12-22T04:05:00.000Z' });
    insertNote(t.db, { leadId: ids.salesKabir, authorId: 4, createdAt: '2026-12-22T02:05:00.000Z' });

    for (const user of ACCESS_USERS) {
      for (const lead of leads) {
        const res = await t.request(`/api/leads/${lead.id}`, { userId: user.id });
        if (canSeeLead(user, lead)) {
          assert.equal(res.status, 200, `${user.name} should open ${lead.name}`);
          assert.equal(res.body.id, lead.id);
          assert.equal(res.body.name, lead.name);
          assert.equal(res.body.team, lead.team);
          assert.ok(Array.isArray(res.body.notes));
        } else {
          assert.equal(res.status, 404, `${user.name} should not open ${lead.name}`);
          assert.equal(res.body.name, undefined);
          assert.equal(res.body.notes, undefined);
          assert.equal(res.body.email, undefined);
          assert.equal(res.body.message, undefined);
        }
      }
    }
  } finally {
    await t.close();
  }
});

test('note access follows the same lead permissions and unauthorized attempts insert nothing', async () => {
  const t = await startTestServer();
  try {
    seedUsers(t.db);
    const ids = seedAccessLeads(t.db);
    const leads = [
      { id: ids.salesRavi, team: 'sales', owner_id: 2, name: 'sales-ravi' },
      { id: ids.salesKabir, team: 'sales', owner_id: 4, name: 'sales-kabir' },
      { id: ids.salesOpen, team: 'sales', owner_id: null, name: 'sales-open' },
      { id: ids.accountsMeera, team: 'accounts', owner_id: 3, name: 'accounts-meera' },
      { id: ids.accountsNeha, team: 'accounts', owner_id: 5, name: 'accounts-neha' },
      { id: ids.accountsOpen, team: 'accounts', owner_id: null, name: 'accounts-open' },
    ];

    for (const user of ACCESS_USERS) {
      for (const lead of leads) {
        const before = t.db.prepare('SELECT COUNT(*) AS n FROM notes WHERE lead_id = ?').get(lead.id).n;
        const res = await t.request(`/api/leads/${lead.id}/notes`, {
          method: 'POST',
          userId: user.id,
          body: { text: `${user.name} note on ${lead.name}` },
        });
        const after = t.db.prepare('SELECT COUNT(*) AS n FROM notes WHERE lead_id = ?').get(lead.id).n;

        if (canSeeLead(user, lead)) {
          assert.equal(res.status, 201, `${user.name} should add a note to ${lead.name}`);
          assert.equal(after, before + 1);
        } else {
          assert.equal(res.status, 404, `${user.name} should not add a note to ${lead.name}`);
          assert.equal(after, before, `${user.name} unauthorized note created a record on ${lead.name}`);
        }
      }
    }

    const raviAccounts = await t.request(`/api/leads/${ids.accountsMeera}/notes`, {
      method: 'POST',
      userId: 2,
      body: { text: 'Sales manager should not write here' },
    });
    assert.equal(raviAccounts.status, 404);
    assert.equal(
      t.db.prepare('SELECT COUNT(*) AS n FROM notes WHERE lead_id = ? AND content = ?').get(
        ids.accountsMeera,
        'Sales manager should not write here',
      ).n,
      0,
    );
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
