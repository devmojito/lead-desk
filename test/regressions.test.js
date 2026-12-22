import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, copyFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { openDb, migrate } from '../server/db.js';
import { createApp } from '../server/app.js';
import { createMailer } from '../server/lib/mailer.js';
import { startTestServer, addUser } from './helpers.js';

const ROOT = resolve(import.meta.dirname, '..');

async function startWithSharedDb(db, { clock, delayMs = 5 } = {}) {
  const app = createApp({ db, mailer: createMailer(db, { delayMs }), clock });
  const server = await new Promise((r) => {
    const s = app.listen(0, () => r(s));
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  async function request(path, { method = 'GET', body, userId } = {}) {
    const res = await fetch(base + path, {
      method,
      headers: { 'content-type': 'application/json', ...(userId ? { 'x-user-id': String(userId) } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: res.status, body: await res.json().catch(() => null) };
  }
  return { request, close: () => new Promise((r) => server.close(r)) };
}

// Problem 1: Late-night / post-midnight IST leads missing from digest when server TZ is UTC.
test('digest includes full yesterday IST window even when server runs in UTC', () => {
  const script = `
    import assert from 'node:assert/strict';
    import { openDb, migrate } from './server/db.js';
    import { runDigest, digestWindow } from './server/lib/digest.js';
    import { createMailer } from './server/lib/mailer.js';

    // 2026-12-22 09:00 IST == 2026-12-22 03:30 UTC
    const now = new Date('2026-12-22T03:30:00.000Z');
    const win = digestWindow(now);
    assert.equal(win.ymd, '2026-12-21');
    assert.equal(win.start.toISOString(), '2026-12-20T18:30:00.000Z');
    assert.equal(win.end.toISOString(), '2026-12-21T18:29:59.999Z');

    const db = openDb(':memory:');
    migrate(db);
    const ins = db.prepare('INSERT INTO leads (name, email, message, created_at) VALUES (?, ?, ?, ?)');
    ins.run('Day Before', 'before@test.example', 'msg', '2026-12-20T18:29:59.999Z');      // Dec 20 23:59:59.999 IST
    ins.run('IST Midnight', 'mid@test.example', 'msg', '2026-12-20T18:30:00.000Z');       // Dec 21 00:00:00.000 IST
    ins.run('IST 02:15', 'night@test.example', 'msg', '2026-12-20T20:45:00.000Z');        // Dec 21 02:15:00.000 IST
    ins.run('IST 05:29', 'early@test.example', 'msg', '2026-12-20T23:59:59.999Z');        // Dec 21 05:29:59.999 IST
    ins.run('IST 05:30', 'morn@test.example', 'msg', '2026-12-21T00:00:00.000Z');         // Dec 21 05:30:00.000 IST
    ins.run('IST 23:59', 'late@test.example', 'msg', '2026-12-21T18:29:59.999Z');         // Dec 21 23:59:59.999 IST
    ins.run('Today Midnight', 'today@test.example', 'msg', '2026-12-21T18:30:00.000Z');   // Dec 22 00:00:00.000 IST

    const result = await runDigest(db, createMailer(db, { delayMs: 0 }), now);
    assert.equal(result.date, '2026-12-21');
    assert.deepEqual(
      result.leads.map((l) => l.name),
      ['IST Midnight', 'IST 02:15', 'IST 05:29', 'IST 05:30', 'IST 23:59'],
    );
  `;
  execFileSync(process.execPath, ['--input-type=module', '-e', script], {
    cwd: ROOT,
    env: { ...process.env, TZ: 'UTC' },
    stdio: 'pipe',
  });
});

// Problem 2: Leads today counter must be backed by the database and respect IST day rollover.
test('leadsToday stays consistent across multiple app instances sharing one database', async () => {
  const db = openDb(':memory:');
  migrate(db);
  const now = new Date('2026-12-22T06:00:00.000Z'); // 11:30 IST
  const instanceA = await startWithSharedDb(db, { clock: () => now, delayMs: 0 });
  const instanceB = await startWithSharedDb(db, { clock: () => now, delayMs: 0 });
  try {
    await instanceA.request('/api/leads', {
      method: 'POST',
      body: { name: 'A1', email: 'a1@test.example', message: 'Hello' },
    });
    await instanceA.request('/api/leads', {
      method: 'POST',
      body: { name: 'A2', email: 'a2@test.example', message: 'Hello' },
    });

    const statsA = await instanceA.request('/api/stats');
    const statsB = await instanceB.request('/api/stats');
    assert.equal(statsA.status, 200);
    assert.equal(statsB.status, 200);
    assert.equal(statsA.body.leadsToday, 2);
    assert.equal(statsB.body.leadsToday, 2);
  } finally {
    await instanceA.close();
    await instanceB.close();
  }
});

test('leadsToday rolls over at IST midnight even without new POST requests', () => {
  const script = `
    import assert from 'node:assert/strict';
    import { openDb, migrate } from './server/db.js';
    import { createApp } from './server/app.js';
    import { createMailer } from './server/lib/mailer.js';

    const db = openDb(':memory:');
    migrate(db);
    let now = new Date('2026-12-21T18:15:00.000Z'); // Dec 21 23:45 IST
    const app = createApp({ db, mailer: createMailer(db, { delayMs: 0 }), clock: () => now });
    const server = await new Promise((r) => { const s = app.listen(0, () => r(s)); });
    const base = 'http://127.0.0.1:' + server.address().port;
    try {
      await fetch(base + '/api/leads', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name: 'Late Dec 21', email: 'l@test.example', message: 'Hi' }),
      });
      assert.equal((await (await fetch(base + '/api/stats')).json()).leadsToday, 1);

      // Move to Dec 22 00:15 IST (still Dec 21 18:45 UTC).
      now = new Date('2026-12-21T18:45:00.000Z');
      assert.equal((await (await fetch(base + '/api/stats')).json()).leadsToday, 0);

      // New lead arriving after IST midnight counts for Dec 22.
      await fetch(base + '/api/leads', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name: 'Early Dec 22', email: 'e@test.example', message: 'Hi' }),
      });
      assert.equal((await (await fetch(base + '/api/stats')).json()).leadsToday, 1);
    } finally {
      await new Promise((r) => server.close(r));
    }
  `;
  execFileSync(process.execPath, ['--input-type=module', '-e', script], {
    cwd: ROOT,
    env: { ...process.env, TZ: 'UTC' },
    stdio: 'pipe',
  });
});

// Problem 3: GET /api/leads must avoid N+1 database queries.
test('GET /api/leads executes a constant number of SQL queries regardless of lead count', async () => {
  const db = openDb(':memory:');
  migrate(db);
  addUser(db, { id: 1, role: 'admin', team: 'sales' });
  addUser(db, { id: 2, role: 'manager', team: 'sales' });

  const insertLead = db.prepare(
    'INSERT INTO leads (name, email, message, team, owner_id, created_at) VALUES (?, ?, ?, ?, ?, ?)',
  );
  const insertNote = db.prepare(
    'INSERT INTO notes (lead_id, author_id, body, content, created_at) VALUES (?, ?, ?, ?, ?)',
  );

  for (let i = 0; i < 120; i++) {
    const created = new Date(Date.UTC(2026, 11, 1, 0, i)).toISOString();
    const ownerId = i % 2 === 0 ? 2 : null;
    const { lastInsertRowid } = insertLead.run(`Lead ${i}`, `l${i}@test.example`, 'Msg', 'sales', ownerId, created);
    for (let n = 0; n < i % 3; n++) {
      insertNote.run(lastInsertRowid, 2, `Note ${n}`, `Note ${n}`, created);
    }
  }

  let queries = 0;
  const origPrepare = db.prepare.bind(db);
  db.prepare = (sql) => {
    queries += 1;
    return origPrepare(sql);
  };

  const server = await startWithSharedDb(db, { delayMs: 0 });
  try {
    queries = 0;
    const res = await server.request('/api/leads', { userId: 1 });
    assert.equal(res.status, 200);
    assert.equal(res.body.length, 120);
    assert.ok(queries <= 2, `Expected <= 2 queries (auth + list), got ${queries}`);

    // Verify returned fields stay accurate (newest lead is i = 119: ownerId null, 119 % 3 = 2 notes).
    assert.equal(res.body[0].name, 'Lead 119');
    assert.equal(res.body[0].owner_name, null);
    assert.equal(res.body[0].notes_count, 2);

    // Lead 118: ownerId 2 ('User 2'), 118 % 3 = 1 note.
    assert.equal(res.body[1].name, 'Lead 118');
    assert.equal(res.body[1].owner_name, 'User 2');
    assert.equal(res.body[1].notes_count, 1);

    // Lead 117: ownerId null, 117 % 3 = 0 notes.
    assert.equal(res.body[2].name, 'Lead 117');
    assert.equal(res.body[2].notes_count, 0);
  } finally {
    await server.close();
  }
});

// Problem 4: Role-based team scoping on list, detail, and note creation endpoints.
test('managers and members can only access leads allowed by their role and team', async () => {
  const t = await startTestServer();
  try {
    addUser(t.db, { id: 1, role: 'admin', team: 'sales' });
    addUser(t.db, { id: 2, role: 'manager', team: 'sales' });
    addUser(t.db, { id: 3, role: 'manager', team: 'accounts' });
    addUser(t.db, { id: 4, role: 'member', team: 'sales' });
    addUser(t.db, { id: 5, role: 'member', team: 'sales' });

    const ins = t.db.prepare('INSERT INTO leads (id, name, email, message, team, owner_id) VALUES (?, ?, ?, ?, ?, ?)');
    ins.run(1, 'Sales Mine', 's1@test.example', 'Hi', 'sales', 4);
    ins.run(2, 'Sales Other', 's2@test.example', 'Hi', 'sales', 5);
    ins.run(3, 'Sales Unassigned', 's3@test.example', 'Hi', 'sales', null);
    ins.run(4, 'Accounts Owned', 'a1@test.example', 'Hi', 'accounts', 3);

    // List endpoint scoping.
    assert.deepEqual((await t.request('/api/leads', { userId: 1 })).body.map((l) => l.id).sort(), [1, 2, 3, 4]);
    assert.deepEqual((await t.request('/api/leads', { userId: 2 })).body.map((l) => l.id).sort(), [1, 2, 3]);
    assert.deepEqual((await t.request('/api/leads', { userId: 3 })).body.map((l) => l.id).sort(), [4]);
    assert.deepEqual((await t.request('/api/leads', { userId: 4 })).body.map((l) => l.id).sort(), [1, 3]);

    // Detail endpoint scoping (blocks cross-team and unassigned-to-other-member IDOR).
    assert.equal((await t.request('/api/leads/4', { userId: 2 })).status, 404);
    assert.equal((await t.request('/api/leads/1', { userId: 3 })).status, 404);
    assert.equal((await t.request('/api/leads/2', { userId: 4 })).status, 404);
    assert.equal((await t.request('/api/leads/4', { userId: 4 })).status, 404);
    assert.equal((await t.request('/api/leads/4', { userId: 3 })).status, 200);
    assert.equal((await t.request('/api/leads/1', { userId: 2 })).status, 200);
    assert.equal((await t.request('/api/leads/4', { userId: 1 })).status, 200);

    // Note creation endpoint scoping.
    assert.equal((await t.request('/api/leads/4/notes', { method: 'POST', userId: 2, body: { text: 'Nope' } })).status, 404);
    assert.equal((await t.request('/api/leads/2/notes', { method: 'POST', userId: 4, body: { text: 'Nope' } })).status, 404);
    assert.equal((await t.request('/api/leads/4/notes', { method: 'POST', userId: 3, body: { text: 'Allowed' } })).status, 201);
  } finally {
    await t.close();
  }
});

// Problem 5: Backfill migration restores notes.content for rows created before migration 003.
test('migrations backfill notes.content from body without overwriting existing content', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'lead-desk-mig-'));
  try {
    copyFileSync(join(ROOT, 'server/migrations/001_init.sql'), join(dir, '001_init.sql'));
    copyFileSync(join(ROOT, 'server/migrations/002_notes.sql'), join(dir, '002_notes.sql'));

    const db = openDb(':memory:');
    migrate(db, dir);
    addUser(db, { id: 1, role: 'admin', team: 'sales' });
    db.prepare("INSERT INTO leads (id, name, email, message, team) VALUES (1, 'Lead', 'l@test.example', 'Hi', 'sales')").run();
    db.prepare("INSERT INTO notes (id, lead_id, author_id, body) VALUES (1, 1, 1, 'Legacy note text')").run();

    // Simulate production state right after 003 ran.
    copyFileSync(join(ROOT, 'server/migrations/003_notes_content.sql'), join(dir, '003_notes_content.sql'));
    migrate(db, dir);
    // Simulate a newer post-003 note whose content is already populated and must not be overwritten.
    db.prepare(
      "INSERT INTO notes (id, lead_id, author_id, body, content) VALUES (2, 1, 1, 'old body', 'new content')",
    ).run();

    // Apply all current migrations (004+).
    migrate(db);

    const server = await startWithSharedDb(db, { delayMs: 0 });
    try {
      const res = await server.request('/api/leads/1', { userId: 1 });
      assert.equal(res.status, 200);
      assert.equal(res.body.notes.length, 2);
      assert.equal(res.body.notes[0].text, 'Legacy note text');
      assert.equal(res.body.notes[1].text, 'new content');
    } finally {
      await server.close();
    }
  } finally {
    rmSync(dir, { recursive: true });
  }
});

test('seed script populates notes.content as well as notes.body', () => {
  const dir = mkdtempSync(join(tmpdir(), 'lead-desk-seed-'));
  const dbPath = join(dir, 'seed.db');
  try {
    execFileSync(process.execPath, ['server/seed.js'], {
      cwd: ROOT,
      env: { ...process.env, DB_PATH: dbPath },
      stdio: 'pipe',
    });
    const db = openDb(dbPath);
    const row = db.prepare('SELECT COUNT(*) AS total, COUNT(body) AS with_body, COUNT(content) AS with_content FROM notes').get();
    assert.ok(row.total > 0);
    assert.equal(row.with_body, row.total);
    assert.equal(row.with_content, row.total);
  } finally {
    rmSync(dir, { recursive: true });
  }
});

// Problem 6: Concurrent and sequential duplicate submission_id must create one lead and send one email.
test('duplicate submission_id (concurrent and sequential) creates one lead and sends one email', async () => {
  const t = await startTestServer();
  try {
    const payload = {
      name: 'Repeat Visitor',
      email: '  repeat@test.example  ',
      message: 'Please send a quote',
      submission_id: 'sub-uuid-001',
    };

    const [r1, r2] = await Promise.all([
      t.request('/api/leads', { method: 'POST', body: payload }),
      t.request('/api/leads', { method: 'POST', body: payload }),
    ]);
    const r3 = await t.request('/api/leads', { method: 'POST', body: payload });

    const statuses = [r1.status, r2.status, r3.status].sort();
    assert.deepEqual(statuses, [200, 200, 201]);
    assert.equal(r1.body.id, r2.body.id);
    assert.equal(r2.body.id, r3.body.id);
    assert.equal(t.db.prepare('SELECT COUNT(*) AS n FROM leads').get().n, 1);
    assert.equal(t.db.prepare('SELECT COUNT(*) AS n FROM outbox').get().n, 1);
    assert.equal(t.db.prepare('SELECT to_addr FROM outbox').get().to_addr, 'repeat@test.example');
  } finally {
    await t.close();
  }
});

test('leads without submission_id or with blank submission_id are still created separately', async () => {
  const t = await startTestServer();
  try {
    const r1 = await t.request('/api/leads', {
      method: 'POST',
      body: { name: 'One', email: 'one@test.example', message: 'Hi' },
    });
    const r2 = await t.request('/api/leads', {
      method: 'POST',
      body: { name: 'Two', email: 'two@test.example', message: 'Hi', submission_id: '' },
    });
    const r3 = await t.request('/api/leads', {
      method: 'POST',
      body: { name: 'Three', email: 'three@test.example', message: 'Hi', submission_id: '   ' },
    });
    assert.equal(r1.status, 201);
    assert.equal(r2.status, 201);
    assert.equal(r3.status, 201);
    assert.equal(t.db.prepare('SELECT COUNT(*) AS n FROM leads').get().n, 3);
    assert.equal(t.db.prepare('SELECT COUNT(*) AS n FROM outbox').get().n, 3);
  } finally {
    await t.close();
  }
});
