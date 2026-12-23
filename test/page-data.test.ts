import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';
import { GROUPS, isReady, readPageData } from '../src/page-data.ts';
import { saveReport } from '../src/report.ts';
import { writeRun } from './page-fakes.ts';

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'castoff-test-'));
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

test('the last run that has an answer has the say, and the night keeps its own', () => {
  writeRun(root, 'night', [{ id: 'one', verdict: 'still_broken' }, { id: 'two', verdict: 'not_reproduced' }, { id: 'three', verdict: 'healed' }]);
  writeRun(root, 'second', [{ id: 'two', verdict: 'error' }, { id: 'one', verdict: 'update_first' }]);
  writeRun(root, 'third', [{ id: 'one' }, { id: 'two', verdict: 'healed' }, { id: 'new', verdict: 'cannot_test' }]);
  const { runs, night, notes } = readPageData(root, ['night', 'second', 'third']);
  assert.deepEqual(runs, ['night', 'second', 'third']);
  assert.deepEqual(night.map(({ story, group }) => [story.id, group]), [['one', 'broken'], ['two', 'unproven'], ['three', 'healed']]);
  assert.deepEqual(notes.map(({ story, run, group }) => [story.id, run, group]), [
    ['one', 'second', 'update'],
    ['two', 'third', 'healed'],
    ['three', 'night', 'healed'],
    ['new', 'third', 'untestable'],
  ]);
});

test('every verdict is in one group, and a note without one is counted too', () => {
  const verdicts = ['healed', 'update_first', 'still_broken', 'not_reproduced', 'could_not_tell', 'flaky', 'error', 'cannot_test', 'not_a_workaround', 'not_fixed_upstream'];
  assert.deepEqual(GROUPS.flatMap((group): readonly string[] => group.verdicts), verdicts);
  writeRun(root, 'night', [...verdicts.map((verdict, i) => ({ id: `n${i}`, verdict })), { id: 'cut-off' }]);
  const { notes } = readPageData(root, ['night']);
  const counts = GROUPS.map(({ key }) => notes.filter(({ group }) => group === key).length);
  assert.deepEqual(counts, [1, 1, 1, 4, 1, 1, 1, 1]);
});

test('the same patches are ready as in the report', () => {
  const failed = { result: 'failed' as const, reasons: ['the tests: one fails'] };
  writeRun(root, 'night', [
    { id: 'good', verdict: 'healed', against: [], tried: { result: 'passed', reasons: [] } },
    { id: 'untried', verdict: 'healed', against: [] },
    { id: 'not-possible', verdict: 'healed', against: [], tried: { result: 'could_not_try', reasons: ['no lockfile'] } },
    { id: 'breaks', verdict: 'healed', against: [], tried: failed },
    { id: 'refused', verdict: 'healed', against: ['It is still needed'], tried: { result: 'passed', reasons: [] } },
    { id: 'no-review', verdict: 'healed' },
  ]);
  const ready = readPageData(root, ['night']).notes.filter(isReady).map(({ story }) => story.id);
  assert.deepEqual(ready, ['good', 'untried', 'not-possible']);
  const report = readFileSync(saveReport(root, 'night').file, 'utf8');
  assert.match(report, /Reviews of the patches: `ready_to_propose` 3,/);
  const inReport = report.split('### Can come off: ').filter((part) => part.includes('Review of the patch: `ready_to_propose`')).map((part) => /^`([^`]+)`/.exec(part)![1]);
  assert.deepEqual(inReport, ready);
});

test('a run that is unknown, not finished or named twice is refused', () => {
  writeRun(root, 'night', [{ id: 'one', verdict: 'healed' }]);
  writeRun(root, 'going', [{ id: 'one', verdict: 'healed' }], { stops: false });
  assert.throws(() => readPageData(root, ['nowhere']), /^Error: there is no run nowhere in the runs folder$/);
  assert.throws(() => readPageData(root, ['night', 'going']), /the run going is not finished/);
  assert.throws(() => readPageData(root, ['night', 'runs/night']), /a run is named twice/);
  assert.throws(() => readPageData(root, ['..']), /not a run in the runs folder/);
});
