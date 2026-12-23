import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { leadScope } from './lib/access.js';
import { runDigest } from './lib/digest.js';
import { createMailer } from './lib/mailer.js';
import { istDayWindow } from './lib/time.js';

const TEAMS = ['sales', 'accounts'];
const DEFAULT_STATIC_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'dist');

export function createApp({
  db,
  mailer = createMailer(db),
  clock = () => new Date(),
  staticDir = DEFAULT_STATIC_DIR,
} = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json());

  function findVisibleLead(user, id) {
    const scope = leadScope(user);
    return db
      .prepare(`SELECT * FROM leads WHERE leads.id = ? AND ${scope.where}`)
      .get(Number(id), ...scope.params);
  }

  function currentUser(req) {
    const id = Number(req.get('x-user-id'));
    if (!id) return null;
    return db.prepare('SELECT * FROM users WHERE id = ?').get(id) ?? null;
  }

  function requireUser(req, res, next) {
    const user = currentUser(req);
    if (!user) return res.status(401).json({ error: 'Not signed in' });
    req.user = user;
    next();
  }

  app.get('/api/health', (req, res) => res.json({ ok: true }));

  app.get('/api/users', (req, res) => {
    res.json(db.prepare('SELECT id, name, role, team FROM users ORDER BY id').all());
  });

  // Public enquiry form.
  app.post('/api/leads', async (req, res) => {
    const { name, email, phone, message, team, submission_id } = req.body ?? {};
    if (!name?.trim() || !email?.includes('@') || !message?.trim()) {
      return res.status(400).json({ error: 'Name, a valid email and a message are required' });
    }
    const leadTeam = TEAMS.includes(team) ? team : 'sales';
    const submissionId =
      typeof submission_id === 'string' && submission_id.trim() ? submission_id.trim() : null;

    const findExisting = () =>
      submissionId
        ? db.prepare('SELECT id FROM leads WHERE submission_id = ?').get(submissionId)
        : null;

    const existing = findExisting();
    if (existing) return res.status(200).json({ id: existing.id });

    let result;
    try {
      result = db
        .prepare(
          'INSERT INTO leads (name, email, phone, message, team, submission_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
        )
        .run(
          name.trim(),
          email.trim(),
          phone ?? null,
          message.trim(),
          leadTeam,
          submissionId,
          clock().toISOString(),
        );
    } catch (err) {
      // Another API instance may have inserted the same submission first.
      const concurrent = findExisting();
      if (concurrent) return res.status(200).json({ id: concurrent.id });
      throw err;
    }

    await mailer.send({
      to: email.trim(),
      subject: 'Thanks for your enquiry',
      body: `Hi ${name.trim()}, thanks for getting in touch. Our ${leadTeam} team will reply shortly.`,
    });

    res.status(201).json({ id: Number(result.lastInsertRowid) });
  });

  app.get('/api/stats', (req, res) => {
    const { start, end } = istDayWindow(clock());
    const { count } = db
      .prepare('SELECT COUNT(*) AS count FROM leads WHERE created_at >= ? AND created_at <= ?')
      .get(start.toISOString(), end.toISOString());
    res.json({ leadsToday: count });
  });

  app.get('/api/leads', requireUser, (req, res) => {
    const scope = leadScope(req.user);
    const leads = db
      .prepare(
        `SELECT leads.*, users.name AS owner_name, COUNT(notes.id) AS notes_count
         FROM leads
         LEFT JOIN users ON users.id = leads.owner_id
         LEFT JOIN notes ON notes.lead_id = leads.id
         WHERE ${scope.where}
         GROUP BY leads.id
         ORDER BY leads.created_at DESC`,
      )
      .all(...scope.params);

    res.json(leads);
  });

  app.get('/api/leads/:id', requireUser, (req, res) => {
    const lead = findVisibleLead(req.user, req.params.id);
    if (!lead) return res.status(404).json({ error: 'Lead not found' });

    const notes = db
      .prepare(
        `SELECT notes.id, COALESCE(notes.content, notes.body) AS text, notes.created_at, users.name AS author
         FROM notes JOIN users ON users.id = notes.author_id
         WHERE notes.lead_id = ? ORDER BY notes.created_at`,
      )
      .all(lead.id);

    res.json({ ...lead, notes });
  });

  app.post('/api/leads/:id/notes', requireUser, (req, res) => {
    const text = req.body?.text?.trim();
    if (!text) return res.status(400).json({ error: 'Note text is required' });
    const lead = findVisibleLead(req.user, req.params.id);
    if (!lead) return res.status(404).json({ error: 'Lead not found' });

    const result = db
      .prepare('INSERT INTO notes (lead_id, author_id, body, content) VALUES (?, ?, ?, ?)')
      .run(lead.id, req.user.id, text, text);
    res.status(201).json({ id: Number(result.lastInsertRowid) });
  });

  // Called by the scheduler every morning at 9:00 AM IST.
  app.post('/api/internal/digest', async (req, res) => {
    res.json(await runDigest(db, mailer, clock()));
  });

  // Avoid 404 / default-src 'none' CSP noise when Chrome DevTools or browsers probe these paths.
  app.get('/.well-known/appspecific/com.chrome.devtools.json', (req, res) => {
    res.status(204).end();
  });
  app.get('/favicon.ico', (req, res) => {
    const iconPath = staticDir ? join(staticDir, 'favicon.svg') : null;
    if (iconPath && existsSync(iconPath)) return res.type('image/svg+xml').sendFile(iconPath);
    res.status(204).end();
  });

  // Unknown API routes always return JSON 404 rather than Express's HTML error page.
  app.use('/api', (req, res) => {
    res.status(404).json({ error: 'Not found' });
  });

  // Serve the built frontend when available, otherwise render a minimal API status page.
  const indexHtml = staticDir ? join(staticDir, 'index.html') : null;
  if (indexHtml && existsSync(indexHtml)) {
    app.use(express.static(staticDir));
    app.get(/^(?!\/api(?:\/|$)).*/, (req, res) => {
      res.sendFile(indexHtml);
    });
  } else {
    app.get('/', (req, res) => {
      if (req.accepts('json') && !req.accepts('html')) {
        return res.json({ name: 'Lead Desk API', ok: true, health: '/api/health' });
      }
      res.type('html').send(`<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Lead Desk API</title>
    <link rel="icon" href="data:," />
    <style>
      body { font-family: system-ui, sans-serif; margin: 0; min-height: 100vh; display: grid; place-items: center; background: #f4f6fa; color: #0f172a; }
      main { background: #fff; border: 1px solid #e2e8f0; border-radius: 12px; padding: 28px 32px; max-width: 440px; box-shadow: 0 1px 3px rgba(15, 23, 42, 0.06); }
      h1 { margin: 0 0 8px; font-size: 20px; }
      p { margin: 0 0 14px; color: #475569; line-height: 1.5; }
      a { color: #2563eb; text-decoration: none; font-weight: 500; }
      a:hover { text-decoration: underline; }
      code { background: #f1f5f9; padding: 2px 6px; border-radius: 4px; font-size: 0.9em; }
    </style>
  </head>
  <body>
    <main>
      <h1>Lead Desk API is running</h1>
      <p>Health check: <a href="/api/health"><code>/api/health</code></a></p>
      <p>For the web app in development, run <code>npm run web</code> and open <a href="http://localhost:5173">http://localhost:5173</a>, or run <code>npm run build</code> to serve it here.</p>
    </main>
  </body>
</html>`);
    });
  }

  return app;
}
