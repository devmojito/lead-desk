import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startTestServer } from './helpers.js';

test('duplicate enquiry submissions create one lead and one thank-you email', async () => {
  const t = await startTestServer();

  try {
    const body = {
      name: 'Om Sharma',
      email: 'om@example.com',
      phone: '',
      message: 'I need more information',
      team: 'sales',
      submission_id: 'same-submission-123',
    };

    const responses = await Promise.all([
      t.request('/api/leads', { method: 'POST', body }),
      t.request('/api/leads', { method: 'POST', body }),
    ]);

    assert.ok(responses.every((res) => [200, 201].includes(res.status)));
    assert.equal(responses[0].body.id, responses[1].body.id);

    const leadCount = t.db.prepare(
      'SELECT COUNT(*) AS count FROM leads WHERE submission_id = ?'
    ).get(body.submission_id).count;

    const emailCount = t.db.prepare(
      'SELECT COUNT(*) AS count FROM outbox WHERE to_addr = ?'
    ).get(body.email).count;

    assert.equal(leadCount, 1);
    assert.equal(emailCount, 1);
  } finally {
    await t.close();
  }
});
