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


test('duplicate submissions create only one lead and one thank-you email', async () => {
  const t = await startTestServer();

  try {
    const body = {
      name: 'Test Person',
      email: 'test@mail.example',
      message: 'Hello',
      submission_id: 'submission-123',
    };

    const [first, second] = await Promise.all([
      t.request('/api/leads', { method: 'POST', body }),
      t.request('/api/leads', { method: 'POST', body }),
    ]);

    assert.equal(first.status, 201);
    assert.equal(second.status, 200);
    assert.equal(first.body.id, second.body.id);

    assert.equal(
      t.db.prepare('SELECT COUNT(*) AS n FROM leads').get().n,
      1,
    );

    assert.equal(
      t.db.prepare('SELECT COUNT(*) AS n FROM outbox').get().n,
      1,
    );
  } finally {
    await t.close();
  }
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

test('manager can only list leads from their own team', async () => {
  const t = await startTestServer();

  addUser(t.db, { id: 2, role: 'manager', team: 'sales' });

  await t.request('/api/leads', {
    method: 'POST',
    body: {
      name: 'Sales Lead',
      email: 'sales@mail.example',
      message: 'Sales enquiry',
      team: 'sales',
    },
  });

  await t.request('/api/leads', {
    method: 'POST',
    body: {
      name: 'Accounts Lead',
      email: 'accounts@mail.example',
      message: 'Accounts enquiry',
      team: 'accounts',
    },
  });

  const res = await t.request('/api/leads', { userId: 2 });

  assert.equal(res.status, 200);
  assert.equal(res.body.length, 1);
  assert.equal(res.body[0].team, 'sales');

  await t.close();
});

test('manager cannot access an individual lead from another team', async () => {
  const t = await startTestServer();

  addUser(t.db, { id: 2, role: 'manager', team: 'sales' });

  const lead = await t.request('/api/leads', {
    method: 'POST',
    body: {
      name: 'Accounts Lead',
      email: 'accounts@mail.example',
      message: 'Accounts enquiry',
      team: 'accounts',
    },
  });

  const res = await t.request(`/api/leads/${lead.body.id}`, {
    userId: 2,
  });

  assert.equal(res.status, 404);

  await t.close();
});

test('manager cannot add notes to a lead from another team', async () => {
  const t = await startTestServer();

  addUser(t.db, { id: 2, role: 'manager', team: 'sales' });

  const lead = await t.request('/api/leads', {
    method: 'POST',
    body: {
      name: 'Accounts Lead',
      email: 'accounts@mail.example',
      message: 'Accounts enquiry',
      team: 'accounts',
    },
  });

  const res = await t.request(`/api/leads/${lead.body.id}/notes`, {
    method: 'POST',
    userId: 2,
    body: { text: 'Unauthorized note' },
  });

  assert.equal(res.status, 404);
  assert.equal(
    t.db.prepare('SELECT COUNT(*) AS n FROM notes').get().n,
    0,
  );

  await t.close();
});

test('today stats count leads using IST calendar boundaries', async () => {
  const clock = () => new Date('2026-12-22T09:00:00+05:30');
  const t = await startTestServer({ clock });

  try {
    const insertLead = (name, createdAt) => {
      t.db.prepare(`
        INSERT INTO leads (name, email, message, created_at)
        VALUES (?, ?, ?, ?)
      `).run(name, `${name}@test.example`, 'Test enquiry', createdAt);
    };

    // Inside 22 December IST
    insertLead('Today Lead', '2026-12-22T00:00:00.000Z');

    // Previous IST day
    insertLead('Yesterday Lead', '2026-12-21T18:29:59.999Z');

    // Next IST day
    insertLead('Tomorrow Lead', '2026-12-22T18:30:00.000Z');

    const res = await t.request('/api/stats');

    assert.equal(res.status, 200);
    assert.equal(res.body.leadsToday, 1);
  } finally {
    await t.close();
  }
});