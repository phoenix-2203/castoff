import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { nextLocalTime, openNight } from '../src/night.ts';
import { prepareState } from '../src/state.ts';

test('a killed recheck is continued only by a recheck of the same notes of the same run', async () => {
  const root = mkdtempSync(join(tmpdir(), 'castoff-test-'));
  try {
    prepareState(root);
    const continues = async (recheck: string | null, only: string[] | null) => {
      // A run is named after the millisecond it starts in.
      await sleep(2);
      const { log, continued } = openNight(root, { rehearsal: false, stopAt: null, reopen: false, details: {}, recheck, only });
      // As after a kill: the log ends, and nothing says that the run was stopped.
      log.stop();
      return continued;
    };
    assert.equal(await continues('first', ['a', 'b']), false);
    assert.equal(await continues('first', ['a', 'b']), true);
    assert.equal(await continues('first', ['a']), false);
    assert.equal(await continues('first', null), false);
    assert.equal(await continues('first', null), true);
    assert.equal(await continues('other', null), false);
    assert.equal(await continues(null, null), false);
    assert.equal(await continues(null, null), true);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('nextLocalTime is today when that time is still to come, else tomorrow', () => {
  const evening = new Date(2026, 11, 31, 22, 30);
  assert.deepEqual(nextLocalTime('23:15', evening), new Date(2026, 11, 31, 23, 15));
  assert.deepEqual(nextLocalTime('7:30', evening), new Date(2027, 0, 1, 7, 30));
  assert.deepEqual(nextLocalTime('22:30', evening), new Date(2027, 0, 1, 22, 30));
  for (const text of ['24:00', '7', '07:60', 'noon', '']) assert.throws(() => nextLocalTime(text, evening), /not a time such as/);
});
