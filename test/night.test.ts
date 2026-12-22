import assert from 'node:assert/strict';
import { test } from 'node:test';
import { nextLocalTime } from '../src/night.ts';

test('nextLocalTime is today when that time is still to come, else tomorrow', () => {
  const evening = new Date(2026, 11, 31, 22, 30);
  assert.deepEqual(nextLocalTime('23:15', evening), new Date(2026, 11, 31, 23, 15));
  assert.deepEqual(nextLocalTime('7:30', evening), new Date(2027, 0, 1, 7, 30));
  assert.deepEqual(nextLocalTime('22:30', evening), new Date(2027, 0, 1, 22, 30));
  for (const text of ['24:00', '7', '07:60', 'noon', '']) assert.throws(() => nextLocalTime(text, evening), /not a time such as/);
});
