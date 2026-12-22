import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer, addUser } from './helpers.js';

test('lead list performance indexes exist', async () => {
  const t = await startTestServer();

  try {
    const leadIndexes = t.db.prepare(
      "PRAGMA index_list('leads')"
    ).all().map((index) => index.name);

    const noteIndexes = t.db.prepare(
      "PRAGMA index_list('notes')"
    ).all().map((index) => index.name);

    assert.ok(leadIndexes.includes('idx_leads_created_at'));
    assert.ok(leadIndexes.includes('idx_leads_team_owner_created'));
    assert.ok(noteIndexes.includes('idx_notes_lead_id'));
  } finally {
    await t.close();
  }
});


test('lead list includes owner name and notes count', async () => {
  const t = await startTestServer();

  try {
    addUser(t.db, { id: 1, role: 'admin', team: 'sales' });

    const lead = t.db.prepare(`
      INSERT INTO leads (name, email, message, owner_id)
      VALUES (?, ?, ?, ?)
    `).run('Test Lead', 'test@mail.com', 'Hello', 1);

    t.db.prepare(`
      INSERT INTO notes (lead_id, author_id, body, content)
      VALUES (?, ?, ?, ?)
    `).run(Number(lead.lastInsertRowid), 1, 'Note 1', 'Note 1');

    const res = await t.request('/api/leads', { userId: 1 });

    assert.equal(res.body[0].owner_name, 'User 1');
    assert.equal(res.body[0].notes_count, 1);
  } finally {
    await t.close();
  }
});