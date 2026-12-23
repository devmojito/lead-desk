import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer, addUser } from './helpers.js';
import { openDb, migrate } from '../server/db.js';
import { runDigest } from '../server/lib/digest.js';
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


test('incident 1: digest includes leads received at the end of the previous IST day', async () => {
  const db = openDb(':memory:');
  migrate(db);

  // 23:59:59.999 IST on December 22.
  db.prepare(
    `INSERT INTO leads (name, email, message, team, created_at)
     VALUES (?, ?, ?, ?, ?)`,
  ).run(
    'Late Night Lead',
    'late@test.example',
    'Test message',
    'sales',
    '2026-12-22T18:29:59.999Z',
  );

  // Exactly 00:00 IST on December 23.
  db.prepare(
    `INSERT INTO leads (name, email, message, team, created_at)
     VALUES (?, ?, ?, ?, ?)`,
  ).run(
    'Next Day Lead',
    'next@test.example',
    'Test message',
    'sales',
    '2026-12-22T18:30:00.000Z',
  );

  let sentMessage;

  const mailer = {
    async send(message) {
      sentMessage = message;
    },
  };

  // 09:00 AM IST on December 23.
  const result = await runDigest(
    db,
    mailer,
    new Date('2026-12-23T03:30:00.000Z'),
  );

  assert.equal(result.date, '2026-12-22');
  assert.equal(result.count, 1);
  assert.equal(result.leads[0].name, 'Late Night Lead');

  assert.match(sentMessage.body, /Late Night Lead/);
  assert.doesNotMatch(sentMessage.body, /Next Day Lead/);

  db.close();
});

test('incident 2: leads today count remains consistent across Express instances', async () => {
  const db = openDb(':memory:');
  migrate(db);
  const clock = () => new Date('2026-12-23T03:30:00.000Z');
  const mailer = {
    async send() {},
  };
  // Create the first Express application.
  const app1 = createApp({ db, mailer, clock });
  const server1 = await new Promise((resolve) => {
    const server = app1.listen(0, () => resolve(server));
  });
  let server2;
  try {
    const timestamps = [
      '2026-12-22T18:30:00.000Z',
      '2026-12-23T01:00:00.000Z',
      '2026-12-23T02:00:00.000Z',
    ];
    // Create three leads through the first application.
    for (let i = 0; i < timestamps.length; i += 1) {
      const response = await fetch(
        `http://127.0.0.1:${server1.address().port}/api/leads`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            name: `Test Lead ${i + 1}`,
            email: `lead${i + 1}@test.example`,
            message: 'Test message',
          }),
        },
      );
      assert.equal(response.status, 201);
      const lead = await response.json();
      // Set deterministic timestamps within the current IST day.
      db.prepare(
        'UPDATE leads SET created_at = ? WHERE id = ?',
      ).run(timestamps[i], lead.id);
    }
    // Create a new Express application using the same database.
    const app2 = createApp({ db, mailer, clock });
    server2 = await new Promise((resolve) => {
      const server = app2.listen(0, () => resolve(server));
    });
    // Check the count from the first application.
    const response1 = await fetch(
      `http://127.0.0.1:${server1.address().port}/api/stats`,
    );
    const stats1 = await response1.json();
    // Check the count from the newly created application.
    const response2 = await fetch(
      `http://127.0.0.1:${server2.address().port}/api/stats`,
    );
    const stats2 = await response2.json();
    assert.equal(stats1.leadsToday, 3);
    assert.equal(stats2.leadsToday, 3);
    assert.equal(stats1.leadsToday, stats2.leadsToday);
  } finally {
    await Promise.all([
      new Promise((resolve) => server1.close(resolve)),
      ...(server2
        ? [new Promise((resolve) => server2.close(resolve))]
        : []),
    ]);
    db.close();
  }
});
