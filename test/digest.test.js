import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openDb, migrate } from '../server/db.js';
import { runDigest } from '../server/lib/digest.js';
import { digestWindow } from '../server/lib/digest.js';

test('digest covers the full previous day in IST on a UTC server', () => {
  const previousTZ = process.env.TZ;
  process.env.TZ = 'UTC';

  try {
    const { ymd, start, end } = digestWindow(
      new Date('2026-12-24T03:30:00Z')
    );

    assert.equal(ymd, '2026-12-23');
    assert.equal(start.toISOString(), '2026-12-22T18:30:00.000Z');
    assert.equal(end.toISOString(), '2026-12-23T18:29:59.999Z');
  } finally {
    if (previousTZ === undefined) delete process.env.TZ;
    else process.env.TZ = previousTZ;
  }
});

test('digest includes leads at both edges of the IST day', async () => {
  const db = openDb(':memory:');
  migrate(db);

  const insert = db.prepare('INSERT INTO leads (name, email, message, created_at) VALUES (?, ?, ?, ?)');
  const add = (name, at) => insert.run(name, 'a@mail.example', 'hi', new Date(at).toISOString());

  add('before', '2026-12-22T23:59:59.999+05:30');
  add('first', '2026-12-23T00:00:00.000+05:30');
  add('last', '2026-12-23T23:59:59.999+05:30');
  add('after', '2026-12-24T00:00:00.000+05:30');

  const mailer = { send: async () => {} };
  const result = await runDigest(db, mailer, new Date('2026-12-24T09:00:00+05:30'));

  assert.deepEqual(result.leads.map((l) => l.name), ['first', 'last']);
});