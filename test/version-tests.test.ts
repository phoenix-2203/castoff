import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, test } from 'node:test';
import { decideVerdict } from '../src/verdict.ts';
import type { IssueFacts } from '../src/verdict.ts';
import { testVersions } from '../src/version-tests.ts';
import type { Attempt, TestOptions } from '../src/version-tests.ts';
import type { VersionPlan } from '../src/versions.ts';
import { WaitError } from '../src/waiting.ts';
import { installFakes } from './fakes.ts';

const realPath = process.env['PATH'];
let temp: string;
beforeEach(() => {
  temp = realpathSync(mkdtempSync(join(tmpdir(), 'castoff-test-')));
});
afterEach(() => {
  process.env['PATH'] = realPath;
  rmSync(temp, { recursive: true, force: true });
});

const [BUG, CLEAN, UNSURE] = ['1', '0', '2'];
const PROBE = `import code from 'buggy';\nprocess.exit(code);`;
const FIXED: IssueFacts = { link: 'workaround', kind: 'issue', state: 'closed', stateReason: 'completed', merged: false, cannotTest: null };

/**
 * Runs a plan where every version exits with the code that is given for it. A text instead of a code is how npm fails.
 * Returns the versions in the order npm got them, with `!` after the ones installed with --legacy-peer-deps.
 */
async function run(
  answers: Record<string, string>,
  plan: Partial<VersionPlan> & { old: string; current: string },
  options: TestOptions = {},
  conflicts: readonly string[] = [],
): Promise<{ installs: string[]; attempts: Attempt[] | Error }> {
  const calls = join(temp, 'calls');
  writeFileSync(calls, '');
  const npm = `
    import fs from 'node:fs';
    const { buggy } = JSON.parse(fs.readFileSync('package.json', 'utf8')).dependencies;
    const legacy = process.argv.includes('--legacy-peer-deps');
    fs.appendFileSync(${JSON.stringify(calls)}, buggy + (legacy ? '!' : '') + '\\n');
    const answer = ${JSON.stringify(answers)}[buggy];
    const failure = !legacy && ${JSON.stringify(conflicts)}.includes(buggy) ? 'npm error code ERESOLVE' : answer;
    if (!/^[012]$/.test(failure)) { console.error(failure); process.exit(1); }
    fs.mkdirSync('node_modules/buggy', { recursive: true });
    fs.writeFileSync('node_modules/buggy/index.js', 'module.exports = ' + answer);`;
  process.env['PATH'] = installFakes(join(temp, 'bin'), { npm });
  const request = { packageName: 'buggy', probe: PROBE };
  const attempts = await testVersions(request, { below: [], above: [], ...plan }, options).catch((error: Error) => error);
  return { installs: readFileSync(calls, 'utf8').split('\n').slice(0, -1), attempts };
}

const installs = async (...args: Parameters<typeof run>) => (await run(...args)).installs;

describe('which versions run', () => {
  test('after a healed pair, no more', async () => {
    const plan = { old: '2.0.0', current: '3.0.0', below: ['1.0.0'], above: ['4.0.0'] };
    assert.deepEqual(await installs({ '2.0.0': BUG!, '3.0.0': CLEAN! }, plan), ['2.0.0', '3.0.0']);
  });

  test('below the current one, until one has the bug', async () => {
    const plan = { old: '2.9.0', current: '3.0.0', below: ['2.5.0', '2.0.0', '1.9.0'], above: ['4.0.0'] };
    const answers = { '2.9.0': CLEAN!, '3.0.0': CLEAN!, '2.5.0': UNSURE!, '2.0.0': BUG!, '1.9.0': BUG! };
    assert.deepEqual(await installs(answers, plan), ['2.9.0', '3.0.0', '2.5.0', '2.0.0']);
  });

  test('a flaky one does not end the search', async () => {
    const attempt = { install: 'normal' as const, problem: null, said: '', isPeerConflict: false };
    const done = [{ ...attempt, version: '2.9.0', exitCodes: [1, 1, 0] }, { ...attempt, version: '3.0.0', exitCodes: [0, 0, 0] }];
    const plan = { old: '2.9.0', current: '3.0.0', below: ['2.0.0', '1.9.0'] };
    assert.deepEqual(await installs({ '2.0.0': BUG!, '1.9.0': BUG! }, plan, { done }), ['2.0.0']);
  });

  test('above the current one only when it has the bug, until one does not', async () => {
    const plan = { old: '1.0.0', current: '2.0.0', above: ['2.9.0', '3.9.0', '4.9.0'] };
    const answers = { '1.0.0': BUG!, '2.0.0': BUG!, '2.9.0': BUG!, '3.9.0': CLEAN!, '4.9.0': CLEAN! };
    assert.deepEqual(await installs(answers, plan), ['1.0.0', '2.0.0', '2.9.0', '3.9.0']);
  });

  test('an old version that is newer than the current one and has no bug ends the search above it', async () => {
    const plan = { old: '4.0.0', current: '2.0.0', above: ['2.9.0', '3.9.0', '4.9.0'] };
    const answers = { '4.0.0': CLEAN!, '2.0.0': BUG!, '2.9.0': BUG!, '3.9.0': BUG!, '4.9.0': CLEAN! };
    assert.deepEqual(await installs(answers, plan), ['4.0.0', '2.0.0', '2.9.0', '3.9.0']);
  });

  test('at most 6 more, and the newer ones go first', async () => {
    const above = ['2.9.0', '3.9.0', '4.9.0', '5.9.0', '6.9.0'];
    const plan = { old: '1.9.0', current: '2.0.0', below: ['1.5.0', '1.0.0'], above };
    const answers = Object.fromEntries([...above, '2.0.0'].map((version) => [version, BUG!]));
    const all = await installs({ ...answers, '1.9.0': CLEAN!, '1.5.0': CLEAN!, '1.0.0': CLEAN! }, plan);
    assert.deepEqual(all, ['1.9.0', '2.0.0', ...above, '1.5.0']);
  });

  describe('with more newer versions than the limit', () => {
    const above = ['3.9.0', '4.9.0', '5.9.0', '6.9.0', '7.9.0', '8.9.0', '9.9.0', '10.9.0'];
    const plan = { old: '1.0.0', current: '2.0.0', above };
    /** All have the bug, except the ones that are given. */
    const answers = (others: Record<string, string>) => ({ ...Object.fromEntries(['1.0.0', '2.0.0', ...above].map((version) => [version, BUG!])), ...others });
    const judge = async (others: Record<string, string>, options: TestOptions = {}) => {
      const { installs: all, attempts } = await run(answers(others), plan, options);
      const { verdict, updateTo, newerNotTested, reason } = decideVerdict(FIXED, attempts as Attempt[], plan.current, above);
      return { more: all.slice(2), verdict, updateTo, newerNotTested, reason };
    };

    test('the newest one goes first, and is found when only that one is clean', async () => {
      const { more, verdict, updateTo, newerNotTested } = await judge({ '10.9.0': CLEAN! });
      assert.deepEqual(more, ['10.9.0', '3.9.0', '4.9.0', '5.9.0', '6.9.0', '7.9.0']);
      assert.deepEqual([verdict, updateTo, newerNotTested], ['update_first', '10.9.0', 0]);
    });

    test('a lower clean one ends the search, and is the one to update to', async () => {
      const { more, updateTo } = await judge({ '4.9.0': CLEAN!, '5.9.0': CLEAN!, '10.9.0': CLEAN! });
      assert.deepEqual([more, updateTo], [['10.9.0', '3.9.0', '4.9.0'], '4.9.0']);
    });

    test('when the newest one could not tell, or cannot be installed, the next lower one runs', async () => {
      for (const unclear of [UNSURE!, 'npm error code ETARGET']) {
        const { more, verdict, updateTo } = await judge({ '10.9.0': unclear, '9.9.0': CLEAN! });
        assert.deepEqual(more, ['10.9.0', '9.9.0', '3.9.0', '4.9.0', '5.9.0', '6.9.0']);
        assert.deepEqual([verdict, updateTo], ['update_first', '9.9.0']);
      }
    });

    test('when none of them can tell, it still ends at the limit', async () => {
      const { more, newerNotTested } = await judge(Object.fromEntries(above.map((version) => [version, UNSURE!])));
      assert.deepEqual([more, newerNotTested], [above.toReversed().slice(0, 6), 2]);
    });

    test('when the newest one has the bug, the others go from low to high, and the reason counts the ones left out', async () => {
      const { more, verdict, newerNotTested, reason } = await judge({});
      assert.deepEqual(more, ['10.9.0', '3.9.0', '4.9.0', '5.9.0', '6.9.0', '7.9.0']);
      assert.deepEqual([verdict, newerNotTested], ['still_broken', 2]);
      assert.match(reason, /10\.9\.0 exited 1, 1, 1; 2 newer versions were not tested, because of the limit$/);
    });

    test('after a stop between two versions it goes on in the same order, within the same limit', async () => {
      const done: Attempt[] = [];
      const onAttempt = async (attempt: Attempt) => void done.push(attempt);
      const stopped = await run(answers({ '10.9.0': CLEAN!, '4.9.0': 'npm error code ENOTFOUND' }), plan, { onAttempt });
      assert.ok(stopped.attempts instanceof WaitError);
      const again = await run(answers({ '10.9.0': CLEAN! }), plan, { done: [...done], onAttempt });
      assert.deepEqual(again.installs, ['4.9.0', '5.9.0', '6.9.0', '7.9.0']);
    });

    test('when all of them fit in the limit, the order is from low to high', async () => {
      const six = above.slice(-6);
      assert.deepEqual(await installs(answers({ '10.9.0': CLEAN! }), { ...plan, above: six }), ['1.0.0', '2.0.0', ...six]);
    });

    test('when a newer one without the bug is known already, the order is from low to high', async () => {
      const known = { ...plan, old: '11.0.0' };
      assert.deepEqual(await installs(answers({ '11.0.0': CLEAN! }), known), ['11.0.0', '2.0.0', ...above.slice(0, 6)]);
    });
  });

  test('the same version is not run twice when it is both the old and the current one', async () => {
    assert.deepEqual(await installs({ '2.0.0': CLEAN!, '1.0.0': BUG! }, { old: '2.0.0', current: '2.0.0', below: ['1.0.0'] }), ['2.0.0', '1.0.0']);
  });
});

describe('an install that fails', () => {
  const plan = { old: '2.9.0', current: '3.0.0', below: ['2.5.0', '2.0.0'] };

  test('in the middle is told, and the next version is tried', async () => {
    const told: Attempt[] = [];
    const onAttempt = async (attempt: Attempt) => void told.push(attempt);
    const { installs: all } = await run({ '2.9.0': 'npm error code E404', '3.0.0': CLEAN!, '2.5.0': 'npm error code ETARGET', '2.0.0': BUG! }, plan, { onAttempt });
    assert.deepEqual(all, ['2.9.0', '3.0.0', '2.5.0', '2.0.0']);
    assert.deepEqual(told.map(({ exitCodes }) => exitCodes), [null, [0, 0, 0], null, [1, 1, 1]]);
    assert.match(told[2]!.problem!, /^npm install buggy@2\.5\.0 exited 1: npm error code ETARGET/);
  });

  test('of the current version ends it, because nothing can be compared', async () => {
    const { installs: all, attempts } = await run({ '2.9.0': CLEAN!, '3.0.0': 'npm error code E404' }, plan);
    assert.match((attempts as Error).message, /^npm install buggy@3\.0\.0 exited 1/);
    assert.deepEqual(all, ['2.9.0', '3.0.0']);
  });

  test('for a lost network asks for a wait, and what is done is not done again', async () => {
    const done: Attempt[] = [];
    const onAttempt = async (attempt: Attempt) => void done.push(attempt);
    const answers = { '2.9.0': CLEAN!, '3.0.0': CLEAN!, '2.5.0': 'npm error code ENOTFOUND', '2.0.0': BUG! };
    assert.ok((await run(answers, plan, { onAttempt })).attempts instanceof WaitError);
    const again = await run({ ...answers, '2.5.0': CLEAN! }, plan, { done, onAttempt });
    assert.deepEqual(again.installs, ['2.5.0', '2.0.0']);
    assert.deepEqual((again.attempts as Attempt[]).map(({ version }) => version), ['2.9.0', '3.0.0', '2.5.0', '2.0.0']);
  });
});

test('a peer conflict of a third version runs that one and the current one in the other way, and keeps the rest', async () => {
  const answers = { '2.9.0': CLEAN!, '3.0.0': CLEAN!, '2.0.0': BUG! };
  const { installs: all, attempts } = await run(answers, { old: '2.9.0', current: '3.0.0', below: ['2.0.0'] }, {}, ['2.0.0']);
  assert.deepEqual(all, ['2.9.0', '3.0.0', '2.0.0', '2.0.0!', '3.0.0!']);
  assert.deepEqual((attempts as Attempt[]).map(({ version, install }) => [version, install]), [
    ['2.9.0', 'normal'],
    ['3.0.0', 'normal'],
    ['2.0.0', 'legacy-peer-deps'],
    ['3.0.0', 'legacy-peer-deps'],
  ]);
});
