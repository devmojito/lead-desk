import { test } from 'node:test';
import assert from 'node:assert/strict';
import { digestWindow } from '../server/lib/digest.js';

test('digest covers the full previous day in IST on a UTC server', () => {
  const previousTZ = process.env.TZ;
  process.env.TZ = 'UTC';

  try {
    const { ymd, start, end } = digestWindow(
      new Date('2026-12-24T03:30:00Z')
    );

    assert.equal(ymd, '2026-12-23');
    assert.equal(start.toISOString(), '2026-12-22T18:30:00.000Z');
    assert.equal(end.toISOString(), '2026-12-23T18:29:59.999Z');
  } finally {
    if (previousTZ === undefined) delete process.env.TZ;
    else process.env.TZ = previousTZ;
  }
});