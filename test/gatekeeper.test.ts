import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, test } from 'node:test';
import { asPlainText, merge, publish } from '../src/gatekeeper.ts';
import { readGate, waitForGate } from '../src/sonar.ts';
import { WaitError } from '../src/waiting.ts';
import { createFakeWorld } from './crew-fakes.ts';
import { readOwnRepo, startSonar } from './own-repo-fake.ts';
import type { FakeSonar, SonarPlan } from './own-repo-fake.ts';

const realPath = process.env['PATH'];
let temp: string;
let sonar: FakeSonar;
let effects: () => string[];

async function use(sonarSays: SonarPlan = ['OK'], mayPush = true): Promise<void> {
  const world = createFakeWorld(temp, { sonar: sonarSays, mayPush });
  effects = () => world.effects().filter((line) => line.startsWith('done ')).map((line) => line.slice(5));
  process.env['PATH'] = world.path;
}

beforeEach(async () => {
  temp = mkdtempSync(join(tmpdir(), 'castoff-test-'));
  await use();
  sonar = await startSonar(temp);
  process.env['SONAR_HOST_URL'] = sonar.url;
});
afterEach(async () => {
  await sonar.close();
  delete process.env['SONAR_HOST_URL'];
  process.env['PATH'] = realPath;
  rmSync(temp, { recursive: true, force: true });
});

const proposal = { branch: 'castoff/run/n', files: { 'probes/n/probe.mjs': 'one' }, title: 'Add n', body: 'Why.' };
const quick = { pollMs: 5, limitMs: 30 };

describe('publish and merge', () => {
  test('do each action once, however often they run', async () => {
    const first = await publish(proposal);
    assert.deepEqual(first, { pull: 1, url: 'https://github.com/phoenix-2203/castoff/pull/1', commit: 'c1' });
    assert.deepEqual(await publish(proposal), first);
    await merge(first!);
    await merge(first!);
    assert.deepEqual(effects(), ['branch', 'pull', 'merge']);
    assert.deepEqual(readOwnRepo(temp).commits['c1'], proposal.files);
  });

  test('a repaired file goes on the same branch and pull request, as a new commit', async () => {
    await publish(proposal);
    const again = await publish({ ...proposal, files: { 'probes/n/probe.mjs': 'two' } });
    assert.deepEqual([again!.pull, again!.commit], [1, 'c2']);
    assert.deepEqual(effects(), ['branch', 'pull', 'push']);
  });

  test('nothing is opened when main already has the same files', async () => {
    await merge((await publish(proposal))!);
    assert.equal(await publish({ ...proposal, branch: 'castoff/later/n' }), null);
    assert.deepEqual(effects(), ['branch', 'pull', 'merge']);
  });

  test('without the right to push it says so and tries no write, unless there is nothing to write', async () => {
    await use(['OK'], false);
    await assert.rejects(publish(proposal), { message: 'the login that gh uses has no right to push to phoenix-2203/castoff' });
    assert.deepEqual(effects(), ['rights']);
    assert.deepEqual(readOwnRepo(temp).refs, { main: 'c0' });
    assert.equal(await publish({ ...proposal, files: {} }), null);
    assert.deepEqual(effects(), ['rights']);
  });

  test('a commit that is not the one that passed is never merged', async () => {
    const first = await publish(proposal);
    await publish({ ...proposal, files: { 'probes/n/probe.mjs': 'two' } });
    await assert.rejects(merge(first!), /is at c2, not at c1 which passed/);
    assert.ok(!effects().includes('merge'));
  });
});

describe('the SonarQube result', () => {
  const gate = async (...plan: SonarPlan) => {
    rmSync(join(temp, 'own-repo.json'));
    await use(plan);
    const { pull, commit } = (await publish(proposal))!;
    return waitForGate(pull, commit, quick);
  };

  test('passes when both SonarQube and its check on the commit say so', async () => {
    assert.deepEqual(await gate('OK'), { status: 'passed', problems: [] });
  });

  test('a missing or an old result is never a pass', async () => {
    assert.equal((await gate('NONE')).status, 'missing');
    assert.equal((await gate('OLD')).status, 'missing');
  });

  test('a failure lists the failed conditions and the issues', async () => {
    assert.deepEqual(await gate('ERROR'), {
      status: 'failed',
      problems: ['new_duplicated_lines_density is 12.5, the limit is 3', 'probes/n/probe.mjs:3 javascript:S1: Fix this.'],
    });
  });

  test('a failed check on the commit is a failure, even when the API says OK', async () => {
    assert.equal((await gate('CHECK_FAILS')).status, 'failed');
  });

  test('the other GitHub checks must be there, be done and succeed too', async () => {
    assert.deepEqual(await gate('TESTS_FAIL'), { status: 'blocked', problems: ['the GitHub check "check" ended as failure'] });
    assert.equal((await gate('TESTS_RUN')).status, 'missing');
    assert.equal((await gate('NO_TESTS')).status, 'missing');
  });

  test('a job that tries a patch is not a check of the pull request, neither for nor against', async () => {
    assert.deepEqual(await gate('TRY_RUNS'), { status: 'passed', problems: [] });
    // It cannot stand in for our own tests.
    assert.equal((await gate('ONLY_TRY')).status, 'missing');
  });

  test('a lost network asks for a wait', async () => {
    process.env['SONAR_HOST_URL'] = 'http://127.0.0.1:1';
    await assert.rejects(readGate(1, 'c1'), WaitError);
  });
});

test('asPlainText cannot be closed from inside', () => {
  assert.equal(asPlainText('a ```` b'), "````text\na ''' b\n````");
});
