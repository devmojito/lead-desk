import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDb, migrate } from '../server/db.js';
import { createApp } from '../server/app.js';
import { createMailer } from '../server/lib/mailer.js';
import { startTestServer } from './helpers.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const NOW_IST_MORNING = '2026-12-22T03:30:00.000Z'; // 9:00 AM IST on 22 Dec 2026

async function startInstance(db, { clock } = {}) {
  const app = createApp({ db, mailer: createMailer(db, { delayMs: 0 }), clock });
  const server = await new Promise((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });
  const base = `http://127.0.0.1:${server.address().port}`;

  async function request(path, { method = 'GET', body } = {}) {
    const res = await fetch(base + path, {
      method,
      headers: { 'content-type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: res.status, body: await res.json().catch(() => null) };
  }

  return {
    db,
    request,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

async function withSharedFileDb(run) {
  const dir = mkdtempSync(join(tmpdir(), 'lead-desk-stats-'));
  const dbPath = join(dir, 'lead-desk.db');
  const connections = [];

  function connect() {
    const db = openDb(dbPath);
    connections.push(db);
    return db;
  }

  try {
    const primary = connect();
    migrate(primary);
    return await run({ dbPath, connect, primary });
  } finally {
    for (const db of connections) {
      try {
        db.close();
      } catch {
        // The instance closer may already have closed this handle.
      }
    }
    rmSync(dir, { recursive: true, force: true });
  }
}

function insertLead(db, { name, createdAt }) {
  db.prepare('INSERT INTO leads (name, email, message, created_at) VALUES (?, ?, ?, ?)').run(
    name,
    `${name}@mail.example`,
    'Hello',
    createdAt,
  );
}

async function postLead(instance, name) {
  const res = await instance.request('/api/leads', {
    method: 'POST',
    body: { name, email: `${name}@mail.example`, message: 'Need a quote' },
  });
  assert.equal(res.status, 201);
  return res;
}

test('empty database reports leadsToday 0', async () => {
  const t = await startTestServer({ clock: () => new Date(NOW_IST_MORNING) });
  try {
    const res = await t.request('/api/stats');
    assert.equal(res.status, 200);
    assert.deepEqual(res.body, { leadsToday: 0 });
    assert.equal(t.db.prepare('SELECT COUNT(*) AS n FROM leads').get().n, 0);
  } finally {
    await t.close();
  }
});

test('multiple submissions are reflected in leadsToday and the database', async () => {
  const t = await startTestServer();
  try {
    await postLead(t, 'one');
    await postLead(t, 'two');
    await postLead(t, 'three');

    const stored = t.db.prepare('SELECT COUNT(*) AS n FROM leads').get().n;
    const stats = await t.request('/api/stats');
    assert.equal(stored, 3);
    assert.equal(stats.status, 200);
    assert.deepEqual(stats.body, { leadsToday: 3 });
  } finally {
    await t.close();
  }
});

test('two application instances sharing one database report the same leadsToday count', async () => {
  await withSharedFileDb(async ({ connect }) => {
    const first = await startInstance(connect());
    const second = await startInstance(connect());

    try {
      await postLead(first, 'shared-a');
      await postLead(first, 'shared-b');

      const stored = first.db.prepare('SELECT COUNT(*) AS n FROM leads').get().n;
      const statsA = await first.request('/api/stats');
      const statsB = await second.request('/api/stats');

      assert.equal(stored, 2);
      assert.equal(statsA.status, 200);
      assert.equal(statsB.status, 200);
      assert.deepEqual(statsA.body, { leadsToday: 2 });
      assert.deepEqual(statsB.body, { leadsToday: 2 });
    } finally {
      await first.close();
      await second.close();
    }
  });
});

test('a restarted application instance reports existing leads instead of zero', async () => {
  await withSharedFileDb(async ({ connect }) => {
    const first = await startInstance(connect());
    await postLead(first, 'persist-a');
    await postLead(first, 'persist-b');
    await first.close();

    const restarted = await startInstance(connect());
    try {
      const stored = restarted.db.prepare('SELECT COUNT(*) AS n FROM leads').get().n;
      const stats = await restarted.request('/api/stats');
      assert.equal(stored, 2);
      assert.equal(stats.status, 200);
      assert.deepEqual(stats.body, { leadsToday: 2 });
    } finally {
      await restarted.close();
    }
  });
});

test('leadsToday uses current IST day boundaries from UTC timestamps', async () => {
  const clock = () => new Date(NOW_IST_MORNING);
  const t = await startTestServer({ clock });

  insertLead(t.db, { name: 'previous-ist-day', createdAt: '2026-12-21T18:29:59.999Z' }); // 21 Dec 23:59:59.999 IST
  insertLead(t.db, { name: 'ist-midnight', createdAt: '2026-12-21T18:30:00.000Z' }); // 22 Dec 00:00 IST
  insertLead(t.db, { name: 'during-ist-day', createdAt: '2026-12-22T03:00:00.000Z' }); // 22 Dec 08:30 IST
  insertLead(t.db, { name: 'next-ist-midnight', createdAt: '2026-12-22T18:30:00.000Z' }); // 23 Dec 00:00 IST

  try {
    const stats = await t.request('/api/stats');
    const todayCount = t.db
      .prepare('SELECT COUNT(*) AS n FROM leads WHERE created_at >= ? AND created_at < ?')
      .get('2026-12-21T18:30:00.000Z', '2026-12-22T18:30:00.000Z').n;

    assert.equal(t.db.prepare('SELECT COUNT(*) AS n FROM leads').get().n, 4);
    assert.equal(todayCount, 2);
    assert.equal(stats.status, 200);
    assert.deepEqual(stats.body, { leadsToday: 2 });
  } finally {
    await t.close();
  }
});

test('leadsToday stays correct under a UTC runtime', () => {
  const spawned = spawnSync(process.execPath, [join(ROOT, 'test', 'stats-worker.mjs')], {
    cwd: ROOT,
    encoding: 'utf8',
    env: {
      ...process.env,
      TZ: 'UTC',
      STATS_WORKER_INPUT: JSON.stringify({ now: NOW_IST_MORNING }),
    },
  });
  assert.equal(spawned.status, 0, spawned.stderr || spawned.stdout);
  const result = JSON.parse(spawned.stdout);
  assert.equal(result.tz, 'UTC');
  assert.equal(result.stored, 4);
  assert.deepEqual(result.stats, { leadsToday: 2 });
});
