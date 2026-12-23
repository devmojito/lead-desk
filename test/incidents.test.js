import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { migrate, openDb } from '../server/db.js';
import { addUser, startTestServer } from './helpers.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

test('daily digest includes leads from just after midnight IST', () => {
  const dbUrl = pathToFileURL(join(ROOT, 'server', 'db.js')).href;
  const digestUrl = pathToFileURL(join(ROOT, 'server', 'lib', 'digest.js')).href;
  const script = `
    import { openDb, migrate } from ${JSON.stringify(dbUrl)};
    import { runDigest } from ${JSON.stringify(digestUrl)};
    const db = openDb(':memory:');
    migrate(db);
    const insert = db.prepare(
      'INSERT INTO leads (name, email, message, team, created_at) VALUES (?, ?, ?, ?, ?)',
    );
    // 00:30 IST on 21 Dec and 23:30 IST on 21 Dec, stored in UTC.
    insert.run('Just After Midnight', 'night@mail.example', 'Hi', 'sales', '2026-12-20T19:00:00.000Z');
    insert.run('Late Evening', 'evening@mail.example', 'Hi', 'sales', '2026-12-21T18:00:00.000Z');
    const sent = [];
    const result = await runDigest(db, { async send(message) { sent.push(message); } }, new Date('2026-12-22T09:00:00+05:30'));
    console.log(JSON.stringify(result.count));
  `;

  // The Mumbai region's Lambda clock is UTC unless configured otherwise; the
  // digest must not depend on the server's local timezone.
  const output = execFileSync(process.execPath, ['--input-type=module', '-e', script], {
    env: { ...process.env, TZ: 'UTC' },
    encoding: 'utf8',
  });
  assert.equal(JSON.parse(output.trim()), 2);
});

test('leads today counter is shared across API instances and resets on IST day change', async (ctx) => {
  let now = new Date('2026-12-22T10:00:00+05:30');
  const clock = () => now;
  const first = await startTestServer({ clock });
  const second = await startTestServer({ clock, db: first.db });
  ctx.after(() => first.close());
  ctx.after(() => second.close());

  await first.request('/api/leads', {
    method: 'POST',
    body: {
      name: 'Today Lead',
      email: 'today@mail.example',
      message: 'Hi',
      submission_id: 'today-1',
    },
  });

  const shared = await second.request('/api/stats');
  assert.equal(shared.status, 200);
  assert.equal(shared.body.leadsToday, 1);

  now = new Date('2026-12-23T00:01:00+05:30');
  const nextDay = await second.request('/api/stats');
  assert.equal(nextDay.body.leadsToday, 0);
});

test('lead list avoids one database query per lead', async (ctx) => {
  const t = await startTestServer();
  ctx.after(() => t.close());
  addUser(t.db, { id: 1, role: 'admin', team: 'sales' });
  addUser(t.db, { id: 2, role: 'member', team: 'sales' });
  const insertLead = t.db.prepare(
    'INSERT INTO leads (name, email, message, team, owner_id, created_at) VALUES (?, ?, ?, ?, ?, ?)',
  );
  const insertNote = t.db.prepare(
    'INSERT INTO notes (lead_id, author_id, body, content) VALUES (?, ?, ?, ?)',
  );
  for (let i = 0; i < 30; i++) {
    const { lastInsertRowid } = insertLead.run(
      `Lead ${i}`,
      `lead${i}@mail.example`,
      'Hi',
      'sales',
      2,
      new Date(Date.UTC(2026, 11, 21, 0, i)).toISOString(),
    );
    insertNote.run(lastInsertRowid, 2, `Note ${i}`, `Note ${i}`);
  }

  const originalPrepare = t.db.prepare.bind(t.db);
  let queries = 0;
  t.db.prepare = (...args) => {
    queries += 1;
    return originalPrepare(...args);
  };

  const res = await t.request('/api/leads', { userId: 1 });
  assert.equal(res.status, 200);
  assert.equal(res.body.length, 30);
  assert.equal(res.body[0].owner_name, 'User 2');
  assert.equal(res.body[0].notes_count, 1);
  // One query to authenticate the user and one to fetch the list.
  assert.ok(queries <= 2, `expected at most 2 queries, got ${queries}`);
});

test('a sales manager only sees sales leads', async (ctx) => {
  const t = await startTestServer();
  ctx.after(() => t.close());
  addUser(t.db, { id: 1, role: 'admin', team: 'sales' });
  addUser(t.db, { id: 2, role: 'manager', team: 'sales' });
  addUser(t.db, { id: 3, role: 'manager', team: 'accounts' });
  const insert = t.db.prepare(
    'INSERT INTO leads (name, email, message, team, owner_id) VALUES (?, ?, ?, ?, ?)',
  );
  insert.run('Sales Lead', 'sales@mail.example', 'Hi', 'sales', 2);
  const { lastInsertRowid: accountsId } = insert.run(
    'Accounts Lead',
    'accounts@mail.example',
    'Hi',
    'accounts',
    3,
  );

  const list = await t.request('/api/leads', { userId: 2 });
  assert.equal(list.status, 200);
  assert.deepEqual(
    list.body.map((lead) => lead.name),
    ['Sales Lead'],
  );

  const otherTeamLead = await t.request(`/api/leads/${accountsId}`, { userId: 2 });
  assert.equal(otherTeamLead.status, 404);

  const adminList = await t.request('/api/leads', { userId: 1 });
  assert.equal(adminList.body.length, 2);
});

test('migration 004 backfills note content from body', async (ctx) => {
  const oldMigrations = mkdtempSync(join(tmpdir(), 'lead-desk-migrations-'));
  try {
    for (const file of ['001_init.sql', '002_notes.sql', '003_notes_content.sql']) {
      copyFileSync(join(ROOT, 'server', 'migrations', file), join(oldMigrations, file));
    }

    const db = openDb(':memory:');
    migrate(db, oldMigrations);
    addUser(db, { id: 1, role: 'admin', team: 'sales' });
    const { lastInsertRowid: leadId } = db
      .prepare('INSERT INTO leads (name, email, message, team) VALUES (?, ?, ?, ?)')
      .run('Old Lead', 'old@mail.example', 'Hi', 'sales');
    // A note written while only `body` existed, as in production before 004.
    db.prepare('INSERT INTO notes (lead_id, author_id, body) VALUES (?, ?, ?)').run(
      leadId,
      1,
      'Called the customer back',
    );

    migrate(db);
    assert.equal(
      db.prepare('SELECT content FROM notes WHERE lead_id = ?').get(leadId).content,
      'Called the customer back',
    );

    const t = await startTestServer({ db });
    ctx.after(() => t.close());
    const res = await t.request(`/api/leads/${leadId}`, { userId: 1 });
    assert.equal(res.status, 200);
    assert.equal(res.body.notes.length, 1);
    assert.equal(res.body.notes[0].text, 'Called the customer back');
  } finally {
    rmSync(oldMigrations, { recursive: true, force: true });
  }
});

test('double-submitting the same form sends one email and creates one lead', async (ctx) => {
  const t = await startTestServer();
  ctx.after(() => t.close());
  const body = {
    name: 'Double Tap',
    email: 'double@mail.example',
    message: 'Please call me',
    submission_id: 'same-submission-id',
  };

  const [first, second] = await Promise.all([
    t.request('/api/leads', { method: 'POST', body }),
    t.request('/api/leads', { method: 'POST', body }),
  ]);

  assert.ok([200, 201].includes(first.status));
  assert.ok([200, 201].includes(second.status));
  assert.equal(first.body.id, second.body.id);
  assert.equal(t.db.prepare('SELECT COUNT(*) AS n FROM leads').get().n, 1);
  assert.equal(t.db.prepare('SELECT COUNT(*) AS n FROM outbox').get().n, 1);
});

test('migration 005 merges duplicate submission ids without merging blank ids', () => {
  const oldMigrations = mkdtempSync(join(tmpdir(), 'lead-desk-mig-005-'));
  try {
    for (const file of [
      '001_init.sql',
      '002_notes.sql',
      '003_notes_content.sql',
      '004_backfill_notes_content.sql',
    ]) {
      copyFileSync(join(ROOT, 'server', 'migrations', file), join(oldMigrations, file));
    }

    const db = openDb(':memory:');
    migrate(db, oldMigrations);
    addUser(db, { id: 1, role: 'admin', team: 'sales' });

    const insertLead = db.prepare(
      'INSERT INTO leads (name, email, message, team, submission_id) VALUES (?, ?, ?, ?, ?)',
    );
    const { lastInsertRowid: firstDup } = insertLead.run(
      'Dup',
      'dup@mail.example',
      'Hi',
      'sales',
      'dup-1',
    );
    const { lastInsertRowid: secondDup } = insertLead.run(
      'Dup',
      'dup@mail.example',
      'Hi',
      'sales',
      'dup-1',
    );
    insertLead.run('Blank One', 'one@mail.example', 'Hi', 'sales', '');
    insertLead.run('Blank Two', 'two@mail.example', 'Hi', 'sales', '   ');

    db.prepare('INSERT INTO notes (lead_id, author_id, body, content) VALUES (?, ?, ?, ?)').run(
      secondDup,
      1,
      'Note on duplicate',
      'Note on duplicate',
    );

    migrate(db);

    const leads = db.prepare('SELECT id, name, submission_id FROM leads ORDER BY id').all();
    assert.equal(leads.length, 3);
    assert.deepEqual(
      leads.map((l) => l.name),
      ['Dup', 'Blank One', 'Blank Two'],
    );
    assert.equal(leads[1].submission_id, null);
    assert.equal(leads[2].submission_id, null);
    assert.equal(db.prepare('SELECT lead_id FROM notes').get().lead_id, Number(firstDup));
  } finally {
    rmSync(oldMigrations, { recursive: true, force: true });
  }
});

test('server serves root, favicon, and devtools probe without 404 or default-src none CSP', async (ctx) => {
  const built = await startTestServer();
  const apiOnly = await startTestServer({ staticDir: null });
  ctx.after(() => built.close());
  ctx.after(() => apiOnly.close());

  for (const srv of [built, apiOnly]) {
    for (const path of ['/', '/favicon.ico', '/.well-known/appspecific/com.chrome.devtools.json']) {
      const res = await fetch(`${srv.url}${path}`);
      assert.ok(
        res.status === 200 || res.status === 204,
        `expected 200 or 204 for ${path}, got ${res.status}`,
      );
      const csp = res.headers.get('content-security-policy') ?? '';
      assert.ok(
        !csp.includes("default-src 'none'"),
        `unexpected restrictive CSP header on ${path}: ${csp}`,
      );
    }

    const missingApi = await fetch(`${srv.url}/api/does-not-exist`);
    assert.equal(missingApi.status, 404);
    assert.deepEqual(await missingApi.json(), { error: 'Not found' });
  }
});
