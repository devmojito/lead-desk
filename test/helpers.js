import { createApp } from '../server/app.js';
import { migrate, openDb } from '../server/db.js';
import { createMailer } from '../server/lib/mailer.js';

// Starts the API on a random port, with a fresh in-memory database by default.
// Pass an existing db to simulate multiple API instances sharing one database.
export async function startTestServer({ clock, db: existingDb, staticDir } = {}) {
  const db = existingDb ?? openDb(':memory:');
  migrate(db);
  const app = createApp({ db, mailer: createMailer(db, { delayMs: 5 }), clock, staticDir });
  const server = await new Promise((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });
  const base = `http://127.0.0.1:${server.address().port}`;

  async function request(path, { method = 'GET', body, userId } = {}) {
    const res = await fetch(base + path, {
      method,
      headers: {
        'content-type': 'application/json',
        ...(userId ? { 'x-user-id': String(userId) } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: res.status, body: await res.json().catch(() => null) };
  }

  return { db, url: base, request, close: () => new Promise((r) => server.close(r)) };
}

export function addUser(db, { id, role, team }) {
  db.prepare('INSERT INTO users (id, name, email, role, team) VALUES (?, ?, ?, ?, ?)').run(
    id,
    `User ${id}`,
    `user${id}@test.example`,
    role,
    team,
  );
}
