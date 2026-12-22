import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';
import { addToQueue, fillQueue, readQueue, saveQueue } from '../src/queue.ts';
import { installFakes } from './fakes.ts';

const realPath = process.env['PATH'];
let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'castoff-test-'));
  mkdirSync(join(root, 'notes'));
});
afterEach(() => {
  process.env['PATH'] = realPath;
  rmSync(root, { recursive: true, force: true });
});

const note = (id: string, rank?: number) => ({
  id,
  repo: 'o/r',
  path: `${id}.js`,
  text: 'remove',
  url: 'https://github.com/a/b/issues/1',
  ...(rank === undefined ? {} : { rank }),
});
const ids = (queue: { id: string }[]) => queue.map(({ id }) => id);

test('the known case comes first, then the best rank', async () => {
  writeFileSync(join(root, 'notes/known-case.json'), JSON.stringify([note('known')]));
  assert.deepEqual(ids(readQueue(root)), ['known']);
  await saveQueue(root, addToQueue(readQueue(root), [note('low', 1), note('high', 12), note('middle', 5)]));
  assert.deepEqual(ids(readQueue(root)), ['known', 'high', 'middle', 'low']);
  assert.deepEqual(readQueue(root), JSON.parse(readFileSync(join(root, 'notes/queue.json'), 'utf8')));
});

test('a note the Scout finds again does not replace the one a person wrote', () => {
  const found = { ...note('known', 14), id: 'other-name' };
  assert.deepEqual(addToQueue([note('known')], [found]), [note('known')]);
});

test('fillQueue stops when every search is done, and says the real number', async () => {
  writeFileSync(join(root, 'notes/known-case.json'), JSON.stringify([note('known')]));
  process.env['PATH'] = installFakes(join(root, 'bin'), { gh: `console.log('[]')` });
  const lines: string[] = [];
  const queries = [{ terms: ['one'], language: 'TypeScript' }];
  await fillQueue({ root, target: 300, queries, searchEveryMs: 0, say: (line) => lines.push(line) });
  assert.equal(lines.at(-1), 'stopped: every search is done, 1 notes in notes/queue.json');
});
