import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer } from './helpers.js';

test('stats counts leads created during the current IST day', async () => {
  const clock = () => new Date('2026-12-21T03:30:00.000Z');
  const { db, request, close } = await startTestServer({ clock });

  try {
    const insertLead = db.prepare(`
      INSERT INTO leads (name, email, message, created_at)
      VALUES (?, ?, ?, ?)
    `);

    // Inside today's IST window
    insertLead.run('Lead 1', 'one@test.com', 'Message 1', '2026-12-20T19:00:00.000Z');
    insertLead.run('Lead 2', 'two@test.com', 'Message 2', '2026-12-21T10:00:00.000Z');

    // Outside today's IST window
    insertLead.run('Lead 3', 'three@test.com', 'Message 3', '2026-12-20T18:00:00.000Z');

    const response = await request('/api/stats');

    assert.equal(response.status, 200);
    assert.equal(response.body.leadsToday, 2);
  } finally {
    await close();
  }
});