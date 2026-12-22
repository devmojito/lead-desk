
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';

test('digest window covers the previous calendar day in IST on a UTC server', () => {
  const script = `
    import { digestWindow } from './server/lib/digest.js';
    const { ymd, start, end } = digestWindow(
      new Date('2026-12-21T03:30:00.000Z')
    );
    console.log(JSON.stringify({
      ymd,
      start: start.toISOString(),
      end: end.toISOString()
    }));
  `;

  const result = spawnSync(
    process.execPath,
    ['--input-type=module', '-e', script],
    {
      encoding: 'utf8',
      env: { ...process.env, TZ: 'UTC' },
    },
  );

  assert.equal(result.status, 0, result.stderr);

  const actual = JSON.parse(result.stdout.trim());

  assert.deepEqual(actual, {
    ymd: '2026-12-20',
    start: '2026-12-19T18:30:00.000Z',
    end: '2026-12-20T18:29:59.999Z',
  });
});
