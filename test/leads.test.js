import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer, addUser } from './helpers.js';
import { runDigest } from '../server/lib/digest.js';
import { createMailer } from '../server/lib/mailer.js';
import { createApp } from '../server/app.js';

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

test('BUG 1: daily digest includes leads created late at night (01:00 AM IST)', async () => {
  const now = new Date('2025-05-15T03:30:00.000Z'); // 9 AM IST on May 15
  const t = await startTestServer({ clock: () => now });

  // 01:00 AM IST on May 14 (yesterday) is 2025-05-13T19:30:00.000Z in UTC
  const lateNightLeadTime = '2025-05-13T19:30:00.000Z';
  t.db.prepare(
    'INSERT INTO leads (name, email, message, team, created_at) VALUES (?, ?, ?, ?, ?)'
  ).run('Late Night Lead', 'late@example.com', 'Hello', 'sales', lateNightLeadTime);

  const digest = await runDigest(t.db, createMailer(t.db, { delayMs: 0 }), now);
  assert.equal(digest.date, '2025-05-14');
  assert.equal(digest.count, 1, 'Late night lead should be included in digest');
  await t.close();
});

test('BUG 2: leads today counter persists across server restarts / fresh app instances', async () => {
  const now = new Date('2025-05-15T09:00:00+05:30');
  const t = await startTestServer({ clock: () => now });

  // Add lead on original app instance
  await t.request('/api/leads', {
    method: 'POST',
    body: { name: 'Lead 1', email: 'l1@mail.example', message: 'Hello' },
  });

  // Create a fresh app instance sharing the same DB (simulating Lambda container spin-up or restart)
  const newApp = createApp({ db: t.db, clock: () => now });
  const req = (path) => new Promise((resolve) => {
    const s = newApp.listen(0, async () => {
      const res = await fetch(`http://127.0.0.1:${s.address().port}${path}`);
      const body = await res.json();
      s.close(() => resolve(body));
    });
  });

  const stats = await req('/api/stats');
  assert.equal(stats.leadsToday, 1, 'leadsToday counter should be 1 from DB, not reset to 0');
  await t.close();
});

test('BUG 3: leads list loads without N+1 query overhead (1 query instead of 2N+1)', async () => {
  const t = await startTestServer();
  addUser(t.db, { id: 1, role: 'admin', team: 'sales' });

  // Insert 50 leads and notes
  const insertLead = t.db.prepare('INSERT INTO leads (name, email, message, team, owner_id) VALUES (?, ?, ?, ?, ?)');
  const insertNote = t.db.prepare('INSERT INTO notes (lead_id, author_id, body, content) VALUES (?, ?, ?, ?)');
  for (let i = 1; i <= 50; i++) {
    const info = insertLead.run(`Lead ${i}`, `lead${i}@mail.example`, 'Message', 'sales', 1);
    const leadId = Number(info.lastInsertRowid);
    insertNote.run(leadId, 1, 'Note 1', 'Note 1');
    insertNote.run(leadId, 1, 'Note 2', 'Note 2');
  }

  // Count DB prepare queries during request
  let queryCount = 0;
  const originalPrepare = t.db.prepare.bind(t.db);
  t.db.prepare = (sql) => {
    queryCount++;
    return originalPrepare(sql);
  };

  const res = await t.request('/api/leads', { userId: 1 });
  assert.equal(res.status, 200);
  assert.equal(res.body.length, 50);
  assert.equal(res.body[0].notes_count, 2);
  assert.equal(res.body[0].owner_name, 'User 1');

  // Should perform <= 5 queries total (including user authentication), NOT 100+ queries
  assert.ok(queryCount <= 5, `Expected <= 5 queries, but executed ${queryCount} queries (N+1 bottleneck)`);
  await t.close();
});

test('BUG 4: sales manager cannot access accounts team leads in list or by ID', async () => {
  const t = await startTestServer();
  addUser(t.db, { id: 2, role: 'manager', team: 'sales' });
  addUser(t.db, { id: 3, role: 'manager', team: 'accounts' });

  // Insert Accounts lead
  const info = t.db
    .prepare('INSERT INTO leads (name, email, message, team) VALUES (?, ?, ?, ?)')
    .run('Accounts Client', 'acc@mail.example', 'Billing query', 'accounts');
  const accountsLeadId = Number(info.lastInsertRowid);

  // 1. Check list access for Sales Manager (userId: 2)
  const listRes = await t.request('/api/leads', { userId: 2 });
  assert.equal(listRes.status, 200);
  assert.equal(listRes.body.length, 0, 'Sales manager should not see accounts team leads in list');

  // 2. Check direct lead retrieval by ID for Sales Manager (userId: 2)
  const detailRes = await t.request(`/api/leads/${accountsLeadId}`, { userId: 2 });
  assert.equal(detailRes.status, 404, 'Sales manager should receive 404 when requesting unauthorized team lead by ID');

  await t.close();
});

test('BUG 5: pre-migration notes are preserved and accessible in lead detail', async () => {
  const t = await startTestServer();
  addUser(t.db, { id: 1, role: 'admin', team: 'sales' });

  const leadInfo = t.db
    .prepare('INSERT INTO leads (name, email, message, team) VALUES (?, ?, ?, ?)')
    .run('Legacy Client', 'legacy@mail.example', 'Old lead', 'sales');
  const leadId = Number(leadInfo.lastInsertRowid);

  // Simulate a note row with body populated but content IS NULL (as left by flawed migration 003)
  t.db
    .prepare('INSERT INTO notes (lead_id, author_id, body, content) VALUES (?, ?, ?, NULL)')
    .run(leadId, 1, 'Important historical note text');

  const res = await t.request(`/api/leads/${leadId}`, { userId: 1 });
  assert.equal(res.status, 200);
  assert.equal(res.body.notes.length, 1);
  assert.equal(res.body.notes[0].text, 'Important historical note text', 'Note text should not be null/empty');

  await t.close();
});

test('BUG 6: duplicate submission_id does not create duplicate lead or email', async () => {
  const t = await startTestServer();
  const subId = 'sub-uuid-test-123';
  const payload = { name: 'Double Tap', email: 'dt@mail.example', message: 'Hello', submission_id: subId };

  const res1 = await t.request('/api/leads', { method: 'POST', body: payload });
  assert.equal(res1.status, 201);
  const firstId = res1.body.id;

  // Resubmit identical request with same submission_id
  const res2 = await t.request('/api/leads', { method: 'POST', body: payload });
  assert.ok(res2.status === 200 || res2.status === 201);
  assert.equal(res2.body.id, firstId, 'Second submission should return the same lead ID');

  const leadCount = t.db.prepare('SELECT COUNT(*) AS n FROM leads WHERE submission_id = ?').get(subId).n;
  assert.equal(leadCount, 1, 'Only 1 lead row should be created for identical submission_id');

  const emailCount = t.db.prepare('SELECT COUNT(*) AS n FROM outbox WHERE to_addr = ?').get('dt@mail.example').n;
  assert.equal(emailCount, 1, 'Only 1 thank-you email should be sent for duplicate submission');

  await t.close();
});
