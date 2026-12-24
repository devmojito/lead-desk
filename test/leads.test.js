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

test('retrying the same enquiry does not create a duplicate lead or email', async () => {
  const t = await startTestServer();
  const body = {
    name: 'Test Person',
    email: 'test@mail.example',
    message: 'Hello',
    submission_id: 'stable-submission-id',
  };

  const first = await t.request('/api/leads', { method: 'POST', body });
  const retry = await t.request('/api/leads', { method: 'POST', body });

  assert.equal(first.status, 201);
  assert.equal(retry.status, 200);
  assert.equal(retry.body.duplicate, true);
  assert.equal(retry.body.id, first.body.id);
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

test('today counter includes persisted leads when the server starts', async () => {
  const t = await startTestServer();
  t.db.prepare(
    'INSERT INTO leads (name, email, message, created_at) VALUES (?, ?, ?, ?)',
  ).run('Existing lead', 'existing@mail.example', 'Hello', new Date().toISOString());

  const res = await t.request('/api/stats');

  assert.equal(res.status, 200);
  assert.equal(res.body.leadsToday, 1);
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

test('lead detail falls back to legacy note body when content is empty', async () => {
  const t = await startTestServer();
  addUser(t.db, { id: 1, role: 'admin', team: 'sales' });
  const lead = t.db.prepare(
    'INSERT INTO leads (name, email, message) VALUES (?, ?, ?)',
  ).run('Lead with legacy note', 'legacy@mail.example', 'Hello');
  t.db.prepare(
    'INSERT INTO notes (lead_id, author_id, body, content) VALUES (?, ?, ?, NULL)',
  ).run(Number(lead.lastInsertRowid), 1, 'Existing note text');

  const res = await t.request(`/api/leads/${lead.lastInsertRowid}`, { userId: 1 });

  assert.equal(res.status, 200);
  assert.equal(res.body.notes[0].text, 'Existing note text');
  await t.close();
});
