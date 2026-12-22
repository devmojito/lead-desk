import { openDb, migrate } from '../server/db.js';
import { createMailer } from '../server/lib/mailer.js';
import { digestWindow, runDigest } from '../server/lib/digest.js';

// node --test loads every file under test/. Only run when a parent test
// spawned this worker with DIGEST_WORKER_INPUT.

async function runWorker() {
  const input = JSON.parse(process.env.DIGEST_WORKER_INPUT || '{}');
  const now = new Date(input.now);
  const window = digestWindow(now);

  const db = openDb(':memory:');
  migrate(db);

  const insert = db.prepare(
    'INSERT INTO leads (name, email, message, team, created_at) VALUES (?, ?, ?, ?, ?)',
  );
  for (const lead of input.leads ?? []) {
    insert.run(lead.name, lead.email, lead.message ?? 'Hello', lead.team ?? 'sales', lead.created_at);
  }

  const result = await runDigest(db, createMailer(db, { delayMs: 0 }), now);
  const outbox = db.prepare('SELECT to_addr, subject, body FROM outbox ORDER BY id DESC').get() ?? null;
  const stored = db.prepare('SELECT name, created_at FROM leads ORDER BY id').all();

  process.stdout.write(
    JSON.stringify({
      tz: Intl.DateTimeFormat().resolvedOptions().timeZone,
      offsetMin: new Date().getTimezoneOffset(),
      window: {
        ymd: window.ymd,
        start: window.start.toISOString(),
        end: window.end.toISOString(),
      },
      result: {
        date: result.date,
        count: result.count,
        names: result.leads.map((lead) => lead.name),
        createdAts: result.leads.map((lead) => lead.created_at),
      },
      stored,
      outbox,
    }),
  );
}

if (process.env.DIGEST_WORKER_INPUT) {
  await runWorker();
}
