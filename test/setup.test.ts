import assert from 'node:assert/strict';
import { test } from 'node:test';

test('omega-core loads on this Node version', async () => {
  const omega = await import('@future-agi/omega-core');
  assert.ok(Object.keys(omega).length > 0);
});
