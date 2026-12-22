import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';
import { NightLog } from '../src/night-log.ts';
import { openStore } from '../src/state.ts';
import { runNote, savedResult } from '../src/workflow.ts';
import type { CrewContext } from '../src/workflow.ts';
import { createFakeWorld } from './crew-fakes.ts';
import type { FakeWorld, FakeWorldOptions } from './crew-fakes.ts';

const realPath = process.env['PATH'];
let temp: string;
let context: CrewContext;
let world: FakeWorld;

beforeEach(() => {
  temp = mkdtempSync(join(tmpdir(), 'castoff-test-'));
  const workDir = join(temp, 'work');
  mkdirSync(workDir);
  context = {
    root: temp,
    workDir,
    store: openStore(temp),
    log: NightLog.start(join(temp, 'runs')),
    waitMs: 10,
    noteMs: 60_000,
  };
});
afterEach(() => {
  process.env['PATH'] = realPath;
  context.log.stop();
  rmSync(temp, { recursive: true, force: true });
});

const runIn = (options: FakeWorldOptions = {}) => {
  world = createFakeWorld(join(temp, 'world'), options);
  process.env['PATH'] = world.path;
  return runNote(world.note('n'), context);
};
const stepsDone = () => world.effects().filter((line) => line.startsWith('done')).map((line) => line.slice(5));
const events = () => readFileSync(context.log.file, 'utf8').trimEnd().split('\n').map((line) => JSON.parse(line));

test('a healed note goes through every step and leaves a probe and a patch', async () => {
  const result = await runIn();
  assert.deepEqual(result, {
    verdict: 'healed',
    reason: 'old exited 1, 1, 1, current exited 0, 0, 0',
    patch: 'probes/n/removal.patch',
    remarks: 'Removed it.',
  });
  assert.deepEqual(stepsDone(), ['issue', 'reader', 'versions', 'prover', 'install-1.0.0', 'install-2.0.0', 'remover']);
  assert.match(readFileSync(join(temp, 'probes/n/probe.mjs'), 'utf8'), /buggy\.broken/);
  assert.match(readFileSync(join(temp, 'probes/n/removal.patch'), 'utf8'), /^-workaround\(\);$/m);
  assert.deepEqual(readdirSync(context.workDir), []);
  assert.deepEqual(await savedResult(context.store, 'n'), result);
});

test('only healed goes on to the Remover', async () => {
  const result = await runIn({ probe: 'process.exit(1);' });
  assert.equal(result.verdict, 'still_broken');
  assert.equal(stepsDone().at(-1), 'install-2.0.0');
  assert.ok(!existsSync(join(temp, 'probes/n/removal.patch')));
});

const decidedEarly: [string, FakeWorldOptions, string, RegExp][] = [
  ['own change', { reading: { link: 'own_change' } }, 'not_a_workaround', /the change that added/],
  ['not planned', { issue: { state_reason: 'not_planned' } }, 'not_fixed_upstream', /not planned/],
  ['unmerged', { issue: { pull_request: { merged_at: null } } }, 'not_fixed_upstream', /without merging/],
  ['needs a browser', { reading: { cannotTest: 'needs a browser', packageName: null } }, 'cannot_test', /needs a browser/],
  ['current version is not from npm', { wanted: 'github:o/buggy' }, 'cannot_test', /package\.json asks for buggy "github:o\/buggy"/],
  ['extra package is not in the project', { reading: { extraPackages: ['helper'] } }, 'cannot_test', /asks for helper/],
];
for (const [name, options, verdict, reason] of decidedEarly) {
  test(`decided without a probe: ${name}`, async () => {
    const result = await runIn(options);
    assert.equal(result.verdict, verdict);
    assert.match(result.reason, reason);
    assert.ok(!stepsDone().includes('prover'));
  });
}

test('the log says where the current version came from', async () => {
  assert.equal((await runIn({ wanted: '^2.0.0' })).verdict, 'healed');
  const looked = events().find(({ event, result }) => event === 'step_done' && result.currentFrom !== undefined);
  assert.deepEqual(looked.result.versions, { old: '1.0.0', current: '2.0.0' });
  assert.deepEqual(looked.result.currentFrom, { buggy: 'the range ^2.0.0 in package.json' });
});

test('an answer that fails the checks is an error that says so', async () => {
  const result = await runIn({ reading: { link: 'healed' } });
  assert.equal(result.verdict, 'error');
  assert.match(result.reason, /versions: the Reader gave a bad answer \(link\)/);
});

test('a usage limit is waited for and never fails the note', async () => {
  const result = await runIn({ tirionFailsOnce: 'You have hit your usage limit' });
  assert.equal(result.verdict, 'healed');
  const waits = events().filter(({ event }) => event === 'wait' || event === 'wait_end');
  assert.deepEqual(waits.map(({ noteId, role, result }) => [noteId, role, result.reason]), [
    ['n', 'reader', 'usage or rate limit'],
    ['n', 'reader', 'usage or rate limit'],
  ]);
});

test('a request that needs a person is refused and logged', async () => {
  const result = await runIn({ tirionFailsOnce: 'permission request denied: fail-on-ask' });
  assert.equal(result.verdict, 'error');
  assert.match(result.reason, /reader: .*permission request denied/);
  assert.ok(events().some(({ event, result }) => event === 'step_failed' && /permission request denied/.test(result)));
});

test('a note that takes too long is an error', async () => {
  context.noteMs = 1500;
  const result = await runIn({ probe: 'setInterval(() => {}, 1000);' });
  assert.equal(result.verdict, 'error');
  assert.match(result.reason, /used up its working time/);
  assert.deepEqual(await savedResult(context.store, 'n'), result);
});
