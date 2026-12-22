import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startTestServer } from './helpers.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DIGEST_NOW = '2026-12-22T03:30:00.000Z'; // 9:00 AM IST on 22 Dec 2026

function runDigestInTz(tz, { now = DIGEST_NOW, leads = [] } = {}) {
  const spawned = spawnSync(process.execPath, [join(ROOT, 'test', 'digest-worker.mjs')], {
    cwd: ROOT,
    encoding: 'utf8',
    env: {
      ...process.env,
      TZ: tz,
      DIGEST_WORKER_INPUT: JSON.stringify({ now, leads }),
    },
  });
  assert.equal(spawned.status, 0, spawned.stderr || spawned.stdout);
  return JSON.parse(spawned.stdout);
}

function lead(name, created_at) {
  return { name, email: `${name}@mail.example`, created_at };
}

test('digest window uses the previous IST calendar day and UTC boundaries', () => {
  const utc = runDigestInTz('UTC');
  assert.equal(utc.tz, 'UTC');
  assert.equal(utc.window.ymd, '2026-12-21');
  assert.equal(utc.window.start, '2026-12-20T18:30:00.000Z');
  assert.equal(utc.window.end, '2026-12-21T18:30:00.000Z');
});

test('digest window is the same in UTC and IST runtimes', () => {
  const utc = runDigestInTz('UTC');
  const ist = runDigestInTz('Asia/Kolkata');
  assert.equal(ist.offsetMin, -330);
  assert.deepEqual(utc.window, ist.window);
});

test('late-night 11:45 PM IST lead is included in the next morning digest', () => {
  const digest = runDigestInTz('UTC', {
    leads: [lead('late-night', '2026-12-21T18:15:00.000Z')], // 21 Dec 2026 23:45 IST
  });

  assert.equal(digest.stored.length, 1);
  assert.equal(digest.stored[0].created_at, '2026-12-21T18:15:00.000Z');
  assert.equal(digest.result.date, '2026-12-21');
  assert.equal(digest.result.count, 1);
  assert.deepEqual(digest.result.names, ['late-night']);
  assert.equal(digest.outbox.subject, 'Lead summary for 2026-12-21');
  assert.match(digest.outbox.body, /1 new leads on 2026-12-21/);
  assert.match(digest.outbox.body, /late-night/);
});

test('lead at 12:00 AM IST on the following day is excluded from the previous digest', () => {
  const digest = runDigestInTz('UTC', {
    leads: [
      lead('still-previous-day', '2026-12-21T18:29:59.999Z'), // 21 Dec 23:59:59.999 IST
      lead('next-midnight', '2026-12-21T18:30:00.000Z'), // 22 Dec 00:00 IST
    ],
  });

  assert.equal(digest.stored.length, 2);
  assert.equal(digest.result.date, '2026-12-21');
  assert.equal(digest.result.count, 1);
  assert.deepEqual(digest.result.names, ['still-previous-day']);
});

test('IST midnight lead at the start of the previous day is included under a UTC runtime', () => {
  const digest = runDigestInTz('UTC', {
    leads: [
      lead('ist-midnight', '2026-12-20T18:30:00.000Z'), // 21 Dec 00:00 IST
      lead('just-after-midnight', '2026-12-20T18:45:00.000Z'), // 21 Dec 00:15 IST
      lead('before-window', '2026-12-20T18:29:59.999Z'), // 20 Dec 23:59:59.999 IST
    ],
  });

  assert.equal(digest.result.date, '2026-12-21');
  assert.equal(digest.result.count, 2);
  assert.deepEqual(digest.result.names, ['ist-midnight', 'just-after-midnight']);
});

test('digest includes every lead stored during the previous IST day', () => {
  const digest = runDigestInTz('UTC', {
    leads: [
      lead('first', '2026-12-20T19:00:00.000Z'),
      lead('second', '2026-12-21T08:00:00.000Z'),
      lead('third', '2026-12-21T18:15:00.000Z'),
    ],
  });

  assert.equal(digest.stored.length, 3);
  assert.equal(digest.result.count, 3);
  assert.deepEqual(digest.result.names, ['first', 'second', 'third']);
  assert.match(digest.outbox.body, /^3 new leads on 2026-12-21:/);
});

test('empty digest reports the previous IST date and a zero count', () => {
  const digest = runDigestInTz('UTC', { leads: [] });
  assert.equal(digest.result.date, '2026-12-21');
  assert.equal(digest.result.count, 0);
  assert.deepEqual(digest.result.names, []);
  assert.equal(digest.outbox.subject, 'Lead summary for 2026-12-21');
  assert.equal(digest.outbox.body, 'No new leads on 2026-12-21.');
});

test('POST /api/internal/digest returns the previous IST date and lead count', async () => {
  const t = await startTestServer({ clock: () => new Date(DIGEST_NOW) });
  t.db
    .prepare('INSERT INTO leads (name, email, message, created_at) VALUES (?, ?, ?, ?)')
    .run('api-late', 'api-late@mail.example', 'Need a quote', '2026-12-21T18:15:00.000Z');
  t.db
    .prepare('INSERT INTO leads (name, email, message, created_at) VALUES (?, ?, ?, ?)')
    .run('api-next-day', 'api-next@mail.example', 'Need a quote', '2026-12-21T18:30:00.000Z');

  const res = await t.request('/api/internal/digest', { method: 'POST' });
  assert.equal(res.status, 200);
  assert.equal(res.body.date, '2026-12-21');
  assert.equal(res.body.count, 1);
  assert.equal(res.body.leads.length, 1);
  assert.equal(res.body.leads[0].name, 'api-late');
  assert.equal(t.db.prepare('SELECT COUNT(*) AS n FROM leads').get().n, 2);

  await t.close();
});
