import { openDb, migrate } from '../server/db.js';
import { createApp } from '../server/app.js';
import { createMailer } from '../server/lib/mailer.js';

if (process.env.STATS_WORKER_INPUT) {
  const input = JSON.parse(process.env.STATS_WORKER_INPUT);
  const db = openDb(':memory:');
  migrate(db);

  const insert = db.prepare('INSERT INTO leads (name, email, message, created_at) VALUES (?, ?, ?, ?)');
  insert.run('previous-ist-day', 'previous@mail.example', 'Hello', '2026-12-21T18:29:59.999Z');
  insert.run('ist-midnight', 'midnight@mail.example', 'Hello', '2026-12-21T18:30:00.000Z');
  insert.run('during-ist-day', 'during@mail.example', 'Hello', '2026-12-22T03:00:00.000Z');
  insert.run('next-ist-midnight', 'next@mail.example', 'Hello', '2026-12-22T18:30:00.000Z');

  const app = createApp({
    db,
    mailer: createMailer(db, { delayMs: 0 }),
    clock: () => new Date(input.now),
  });
  const server = await new Promise((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });

  try {
    const res = await fetch(`http://127.0.0.1:${server.address().port}/api/stats`);
    const stats = await res.json();
    process.stdout.write(
      JSON.stringify({
        tz: Intl.DateTimeFormat().resolvedOptions().timeZone,
        stored: db.prepare('SELECT COUNT(*) AS n FROM leads').get().n,
        stats,
      }),
    );
  } finally {
    await new Promise((resolve) => server.close(resolve));
    db.close();
  }
}
