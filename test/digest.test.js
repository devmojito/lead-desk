import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb, migrate } from '../server/db.js';
import { digestWindow, runDigest } from '../server/lib/digest.js';

test('daily digest includes the previous IST day and excludes adjacent midnight boundaries', async () => {
  const db = openDb(':memory:');
  migrate(db);
  const insertLead = db.prepare(
    'INSERT INTO leads (name, email, message, created_at) VALUES (?, ?, ?, ?)',
  );
  insertLead.run('Before window', 'before@example.com', 'Test', '2026-12-22T18:29:59.999Z');
  insertLead.run('IST midnight', 'midnight@example.com', 'Test', '2026-12-22T18:30:00.000Z');
  insertLead.run('Late night', 'late@example.com', 'Test', '2026-12-23T18:29:59.999Z');
  insertLead.run('Next day', 'next@example.com', 'Test', '2026-12-23T18:30:00.000Z');

  const sent = [];
  const result = await runDigest(db, { send: async (message) => sent.push(message) }, new Date('2026-12-24T03:30:00.000Z'));

  assert.equal(result.date, '2026-12-23');
  assert.deepEqual(result.leads.map((lead) => lead.name), ['IST midnight', 'Late night']);
  assert.equal(result.count, 2);
  assert.match(sent[0].body, /2 new leads on 2026-12-23/);
  db.close();
});

test('digest window uses explicit IST midnights', () => {
  const { ymd, start, end } = digestWindow(new Date('2026-12-24T03:30:00.000Z'));
  assert.equal(ymd, '2026-12-23');
  assert.equal(start.toISOString(), '2026-12-22T18:30:00.000Z');
  assert.equal(end.toISOString(), '2026-12-23T18:30:00.000Z');
});
