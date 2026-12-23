import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { NOTE_MS, NOTE_WAIT_MS } from '../src/crew.ts';
import { NightLog } from '../src/night-log.ts';
import { openStore } from '../src/state.ts';
import { finishLatePull, runNote, savedResult } from '../src/workflow.ts';
import type { CrewContext } from '../src/workflow.ts';
import { createFakeWorld, GOOD_PROBE, UNSURE_PROBE } from './crew-fakes.ts';
import type { FakeWorld, FakeWorldOptions } from './crew-fakes.ts';
import { readOwnRepo, startSonar } from './own-repo-fake.ts';
import type { FakeSonar } from './own-repo-fake.ts';

const realPath = process.env['PATH'];
let temp: string;
let context: CrewContext;
let world: FakeWorld;
let sonar: FakeSonar;

beforeEach(async () => {
  temp = mkdtempSync(join(tmpdir(), 'castoff-test-'));
  const workDir = join(temp, 'work');
  mkdirSync(workDir);
  context = {
    root: temp,
    run: 'the-run',
    runDir: join(temp, 'run'),
    workDir,
    store: openStore(temp, 'the-run', 'n'),
    log: NightLog.start(join(temp, 'runs')),
    waitMs: 10,
    noteMs: NOTE_MS,
    noteWaitMs: NOTE_WAIT_MS,
    gate: { pollMs: 5, limitMs: 30 },
  };
  mkdirSync(join(temp, 'world'));
  sonar = await startSonar(join(temp, 'world'));
  process.env['SONAR_HOST_URL'] = sonar.url;
});
afterEach(async () => {
  await sonar.close();
  delete process.env['SONAR_HOST_URL'];
  process.env['PATH'] = realPath;
  context.log.stop();
  rmSync(temp, { recursive: true, force: true });
});

const TO_REMOVER = ['issue', 'reader', 'versions', 'prover', 'install-1.0.0', 'install-2.0.0', 'remover'];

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
    reason: '1.0.0 exited 1, 1, 1; 2.0.0 (current) exited 0, 0, 0',
    patch: 'run/probes/n/removal.patch',
    remarks: 'Removed it.',
    gate: {
      pull: 1,
      url: 'https://github.com/phoenix-2203/castoff/pull/1',
      commit: 'c1',
      merged: true,
      says: 'merged, after SonarQube and the GitHub checks passed commit c1',
      isLate: false,
    },
    secondTry: null,
    tested: [
      { version: '1.0.0', install: 'normal', exitCodes: [1, 1, 1], problem: null },
      { version: '2.0.0', install: 'normal', exitCodes: [0, 0, 0], problem: null },
    ],
    updateTo: null,
  });
  assert.deepEqual(stepsDone(), [...TO_REMOVER, 'branch', 'pull', 'merge']);
  const probe = readFileSync(join(temp, 'run/probes/n/probe.mjs'), 'utf8');
  const patch = readFileSync(join(temp, 'run/probes/n/removal.patch'), 'utf8');
  assert.match(probe, /buggy\.broken/);
  assert.match(patch, /^-workaround\(\);$/m);
  const { commits, refs, pulls } = readOwnRepo(join(temp, 'world'));
  assert.deepEqual(commits[refs['main']!], { 'probes/n/probe.mjs': probe, 'probes/n/removal.patch': patch });
  assert.equal(pulls[0]!.branch, 'castoff/the-run/n');
  assert.deepEqual(readdirSync(context.workDir), []);
  assert.deepEqual(await savedResult(context.store, 'n'), result);
});

/** How the log says the packages were installed. */
const loggedInstall = () => events().find(({ role, event }) => role === 'judge' && event === 'step_done').result.install;

test('the log says that the packages were installed normally', async () => {
  await runIn();
  assert.equal(loggedInstall(), 'normal');
});

test('a peer conflict with the current version installs both again, and the log says so', async () => {
  assert.equal((await runIn({ peerConflict: true })).verdict, 'healed');
  assert.equal(loggedInstall(), 'legacy-peer-deps');
  assert.deepEqual(stepsDone().filter((name) => name.startsWith('install')), ['install-1.0.0', 'install-1.0.0', 'install-2.0.0']);
});

test('only healed goes on to the Remover', async () => {
  const result = await runIn({ probe: 'process.exit(1);' });
  assert.equal(result.verdict, 'still_broken');
  assert.equal(stepsDone().at(-1), 'install-2.0.0');
  assert.ok(!existsSync(join(temp, 'run/probes/n/removal.patch')));
  assert.equal(result.gate, null);
});

describe('more versions, when the first two do not give healed', () => {
  /** The issue is open from 10 January to 1 February. */
  const day = (date: string) => `2026-${date}T00:00:00Z`;
  const triedIn = (id: string) => stepsDone().filter((name) => name.startsWith(id));

  test('the version of the closing day has the fix already, and an earlier one has the bug', async () => {
    const published = { '1.0.0': day('01-01'), '1.1.0': day('01-15'), '2.0.0': day('03-01') };
    const result = await runIn({ published });
    assert.equal(result.verdict, 'healed');
    assert.deepEqual(triedIn('install'), ['install-1.1.0', 'install-2.0.0', 'install-1.0.0']);
    assert.equal(result.reason, '1.0.0 exited 1, 1, 1; 1.1.0 exited 0, 0, 0; 2.0.0 (current) exited 0, 0, 0');
    // The pull request names the version that showed the bug, and what the probe printed there.
    const { body } = readOwnRepo(join(temp, 'world')).pulls[0]!;
    assert.match(body, /Old version, `buggy 1\.0\.0`: the bug is there/);
    assert.match(body, /old version:\n\n````text\nbroken true\n/);
    assert.deepEqual(events().filter(({ event }) => event === 'version_tested').map(({ result: { version } }) => version), ['1.1.0', '2.0.0', '1.0.0']);
  });

  test('the old version is of a newer major than the current one', async () => {
    const published = { '1.0.0': day('01-01'), '1.1.0': day('01-05'), '2.0.0': day('01-06') };
    const result = await runIn({ published, wanted: '1.1.0' });
    assert.equal(result.verdict, 'healed');
    assert.deepEqual(triedIn('install'), ['install-2.0.0', 'install-1.1.0', 'install-1.0.0']);
  });

  test('a newer version with the bug never counts', async () => {
    const published = { '1.1.0': day('01-05'), '2.0.0': day('01-06') };
    const result = await runIn({ published, wanted: '1.1.0', broken: ['2.0.0'] });
    assert.equal(result.verdict, 'not_reproduced');
    assert.match(result.reason, /^there is no older version to compare with/);
  });

  test('the current version has the bug and a newer one does not: update first, without a patch or a pull request', async () => {
    const published = { '1.0.0': day('01-01'), '2.0.0': day('03-01'), '2.5.0': day('03-05'), '3.0.0': day('04-01'), '4.0.0': day('05-01') };
    const result = await runIn({ published, broken: ['1.0.0', '2.0.0', '2.5.0'] });
    assert.deepEqual([result.verdict, result.updateTo, result.patch, result.gate], ['update_first', '3.0.0', null, null]);
    assert.deepEqual(triedIn('install'), ['install-1.0.0', 'install-2.0.0', 'install-2.5.0', 'install-3.0.0']);
    assert.ok(!stepsDone().includes('remover'));
    assert.deepEqual(await savedResult(context.store, 'n'), result);
  });

  test('no newer version is without the bug', async () => {
    const published = { '1.0.0': day('01-01'), '2.0.0': day('03-01'), '3.0.0': day('04-01') };
    const result = await runIn({ published, broken: ['1.0.0', '2.0.0', '3.0.0'] });
    assert.equal(result.verdict, 'still_broken');
    assert.deepEqual(result.tested!.map(({ version }) => version), ['1.0.0', '2.0.0', '3.0.0']);
  });

  test('newer versions that the limit left out are counted in the result', async () => {
    const newer = [3, 4, 5, 6, 7, 8, 9].map((major) => `${major}.0.0`);
    const published = { '1.0.0': day('01-01'), '2.0.0': day('03-01'), ...Object.fromEntries(newer.map((version) => [version, day('04-01')])) };
    const result = await runIn({ published, broken: Object.keys(published) });
    assert.deepEqual([result.verdict, result.newerNotTested], ['still_broken', 1]);
    assert.match(result.reason, /; 1 newer version was not tested, because of the limit$/);
    assert.ok(!result.tested!.some(({ version }) => version === '8.0.0'));
    assert.deepEqual(await savedResult(context.store, 'n'), result);
  });

  test('an install that fails in the middle is logged, and the next version is tried', async () => {
    const published = { '1.0.0': day('01-01'), '2.0.0': day('01-02'), '2.1.0': day('01-05'), '2.2.0': day('01-15'), '2.3.0': day('03-01') };
    const result = await runIn({ published, wanted: '2.3.0', notInstallable: ['2.1.0'], broken: ['1.0.0'] });
    assert.equal(result.verdict, 'healed');
    assert.deepEqual(triedIn('install'), ['install-2.2.0', 'install-2.3.0', 'install-2.0.0', 'install-1.0.0']);
    const failed = events().filter(({ event }) => event === 'install_failed');
    assert.deepEqual(failed.map(({ noteId, role, result: { version } }) => [noteId, role, version]), [['n', 'judge', '2.1.0']]);
    assert.match(result.tested!.find(({ version }) => version === '2.1.0')!.problem!, /ETARGET/);
  });

  test('a repair waits until every version was tried, and Tirion sees no version number', async () => {
    const published = { '1.0.0': day('01-01'), '1.1.0': day('01-15'), '2.0.0': day('03-01') };
    const probe = `import buggy from 'buggy';\nconsole.log('1.0.0 1.1.0 2.0.0', buggy.broken);\nprocess.exit(2);`;
    const result = await runIn({ published, probe, secondProbe: GOOD_PROBE });
    assert.equal(result.verdict, 'healed');
    const all = ['install-1.1.0', 'install-2.0.0', 'install-1.0.0'];
    assert.deepEqual(stepsDone().slice(4, 11), [...all, 'second-try', ...all]);
    const prompt = readFileSync(join(temp, 'world', 'second-try-prompt.txt'), 'utf8');
    const printed = [...prompt.matchAll(/\[BEGIN RUN [AB] PRINTED .*\]\n(.*)\n\[END/g)].map(([, text]) => text);
    assert.deepEqual(printed, ['[version] [version] [version] false', '[version] [version] [version] false']);
  });
});

describe('the second try of a probe that could not tell', () => {
  const judged = ['install-1.0.0', 'install-2.0.0'];
  const toJudge = ['issue', 'reader', 'versions', 'prover', ...judged];
  const unsure = { old: [2, 2, 2], current: [2, 2, 2] };
  const loggedCodes = () =>
    events().filter(({ role, event }) => role === 'judge' && event === 'step_done').map(({ result }) => result.exitCodes);
  const loggedRepair = () => events().find(({ event, result }) => event === 'step_done' && result.secondTry === true).result;

  test('a repair that gives a clear answer is judged from the start, and its probe is the one that is merged', async () => {
    const result = await runIn({ probe: UNSURE_PROBE, secondProbe: GOOD_PROBE });
    assert.equal(result.verdict, 'healed');
    const healed = { old: [1, 1, 1], current: [0, 0, 0] };
    assert.deepEqual(result.secondTry, { first: unsure, second: healed, says: 'I fixed the setup.' });
    assert.deepEqual(loggedCodes(), [unsure, healed]);
    assert.equal(loggedRepair().changed, true);
    assert.deepEqual(stepsDone(), [...toJudge, 'second-try', ...judged, 'remover', 'branch', 'pull', 'merge']);

    const { commits, refs, pulls } = readOwnRepo(join(temp, 'world'));
    assert.equal(commits[refs['main']!]!['probes/n/probe.mjs'], GOOD_PROBE);
    assert.match(pulls[0]!.body, /This is the second try/);
    assert.match(pulls[0]!.body, /old version:\n\n````text\nbroken true/);
    assert.deepEqual(await savedResult(context.store, 'n'), result);
  });

  test('one version that could not tell is enough for a repair, which can also find that the bug is still there', async () => {
    const probe = `import buggy from 'buggy';\nprocess.exit(buggy.broken ? 1 : 2);`;
    const result = await runIn({ probe, secondProbe: 'process.exit(1);' });
    assert.equal(result.verdict, 'still_broken');
    assert.deepEqual(result.secondTry!.first, { old: [1, 1, 1], current: [2, 2, 2] });
  });

  test('a repair that changes nothing leaves the verdict, and nothing runs again', async () => {
    const result = await runIn({ probe: UNSURE_PROBE });
    assert.equal(result.verdict, 'could_not_tell');
    assert.deepEqual(result.secondTry, { first: unsure, second: null, says: 'It cannot be tested this way.' });
    assert.equal(loggedRepair().changed, false);
    assert.deepEqual(stepsDone(), [...toJudge, 'second-try']);
  });

  test('a second exit 2 is the end: there is no third try', async () => {
    const result = await runIn({ probe: UNSURE_PROBE, secondProbe: `${UNSURE_PROBE}// changed\n` });
    assert.equal(result.verdict, 'could_not_tell');
    assert.deepEqual(result.secondTry, { first: unsure, second: unsure, says: 'I fixed the setup.' });
    assert.deepEqual(stepsDone(), [...toJudge, 'second-try', ...judged]);
  });

  test('a repair that breaks the file does not count, and says so', async () => {
    const result = await runIn({ probe: UNSURE_PROBE, secondProbe: ' ' });
    assert.equal(result.verdict, 'could_not_tell');
    assert.match(result.secondTry!.says, /^the repair did not work: Tirion did not write probe\.mjs/);
  });

  test('a clear answer is never tried again', async () => {
    for (const [probe, verdict] of [['process.exit(0);', 'not_reproduced'], ['process.exit(1);', 'still_broken']] as const) {
      rmSync(join(temp, 'world'), { recursive: true, force: true });
      context.store = openStore(temp, verdict, 'n');
      const result = await runIn({ probe, secondProbe: GOOD_PROBE });
      assert.deepEqual([result.verdict, result.secondTry], [verdict, null]);
      assert.deepEqual(stepsDone(), toJudge);
    }
  });

  test('Tirion sees both runs, but not which one is which', async () => {
    await runIn({ probe: `import buggy from 'buggy';\nconsole.log('saw', buggy.broken);\nprocess.exit(2);` });
    const prompt = readFileSync(join(temp, 'world', 'second-try-prompt.txt'), 'utf8');
    const printed = [...prompt.matchAll(/\[BEGIN RUN ([AB]) PRINTED .*\]\n(.*)\n\[END/g)].map(([, run, text]) => [run, text]);
    assert.deepEqual(printed.map(([run]) => run), ['A', 'B']);
    assert.deepEqual(printed.map(([, text]) => text).sort(), ['saw false', 'saw true']);
    // The log knows which one was shown first.
    assert.equal(printed[0]![1], loggedRepair().runA === 'old' ? 'saw true' : 'saw false');
    assert.doesNotMatch(prompt, /\b(?:old|older|new|newer|healed)\b|current version|1\.0\.0|2\.0\.0/i);
  });
});

test('the pull request says what was not tested, and its links leave no mention elsewhere', async () => {
  await runIn({ probe: `import buggy from 'buggy';\nconsole.log('see https://github.com/a/b/issues/1');\nprocess.exit(buggy.broken ? 1 : 0);` });
  const { title, body } = readOwnRepo(join(temp, 'world')).pulls[0]!;
  assert.equal(title, 'Add probe and patch for n');
  assert.match(body, /The project's own tests were not run/);
  assert.match(body, /`buggy 2\.0\.0`: the bug is gone, three times out of three\. Read from `package\.json`/);
  // GitHub makes no mention of a link that is code.
  const outsideCode = body.replace(/````text\n[\s\S]*?\n````/g, '').replace(/`[^`]*`/g, '');
  assert.match(body, /github\.com/);
  assert.doesNotMatch(outsideCode, /github\.com|#\d/);
});

describe('when SonarQube does not pass the pull request', () => {
  const gated = async (options: FakeWorldOptions) => {
    const { verdict, gate } = await runIn(options);
    // The verdict was proved before, and stays.
    assert.equal(verdict, 'healed');
    return { ...gate!, steps: stepsDone().slice(TO_REMOVER.length) };
  };
  const judged = ['install-1.0.0', 'install-2.0.0'];

  test('it is repaired once, judged again and merged at the new commit', async () => {
    const { merged, says, steps } = await gated({ sonar: ['ERROR', 'OK'] });
    assert.deepEqual([merged, says], [true, 'merged, after SonarQube and the GitHub checks passed commit c2']);
    assert.deepEqual(steps, ['branch', 'pull', 'repair', ...judged, 'push', 'merge']);
    const { commits, refs } = readOwnRepo(join(temp, 'world'));
    assert.match(commits[refs['main']!]!['probes/n/probe.mjs']!, /\/\/ repaired/);
  });

  test('a second failure leaves it open', async () => {
    const { pull, merged, says, steps } = await gated({ sonar: ['ERROR'] });
    assert.deepEqual([pull, merged], [1, false]);
    assert.match(says, /^SonarQube failed it \(new_duplicated_lines_density is 12\.5.*javascript:S1.*\), also after one repair$/);
    assert.deepEqual(steps, ['branch', 'pull', 'repair', ...judged, 'push']);
  });

  test('a repaired probe that proves nothing is not pushed', async () => {
    const { merged, says, steps } = await gated({ sonar: ['ERROR', 'OK'], repairedProbe: 'process.exit(0);' });
    assert.equal(merged, false);
    assert.match(says, /and the repaired probe gives not_reproduced$/);
    assert.deepEqual(steps, ['branch', 'pull', 'repair', ...judged]);
  });

  test('a failed GitHub check leaves it open, without a repair', async () => {
    const { merged, says, steps } = await gated({ sonar: ['TESTS_FAIL'] });
    assert.deepEqual([merged, says], [false, 'SonarQube passed it, but the GitHub check "check" ended as failure']);
    assert.deepEqual(steps, ['branch', 'pull']);
  });

  test('a missing or old result leaves it open, without a repair', async () => {
    for (const says of ['NONE', 'OLD'] as const) {
      rmSync(join(temp, 'world'), { recursive: true, force: true });
      Object.assign(context, { run: says, store: openStore(temp, says, 'n') });
      const outcome = await gated({ sonar: [says] });
      assert.equal(outcome.merged, false);
      assert.equal(outcome.says, 'there was no complete result for commit c1 in time');
      assert.deepEqual(outcome.steps, ['branch', 'pull']);
      assert.equal(outcome.isLate, true);
    }
  });

  test('a result that comes late still decides', async () => {
    const { gate } = await runIn({ sonar: ['NONE'] });
    assert.deepEqual(await finishLatePull('n', gate!, context.log), gate);
    writeFileSync(join(temp, 'world', 'sonar-plan.json'), '["OK"]');
    const late = await finishLatePull('n', gate!, context.log);
    assert.deepEqual([late.merged, late.isLate], [true, false]);
    assert.equal(stepsDone().at(-1), 'merge');
    assert.equal(events().at(-1).event, 'late_result');
  });
});

const decidedEarly: [string, FakeWorldOptions, string, RegExp][] = [
  ['own change', { reading: { link: 'own_change' } }, 'not_a_workaround', /the change that added/],
  ['not planned', { issue: { state_reason: 'not_planned' } }, 'not_fixed_upstream', /not planned/],
  ['unmerged', { issue: { pull_request: { merged_at: null } } }, 'not_fixed_upstream', /without merging/],
  ['needs a browser', { reading: { cannotTest: 'needs a browser', packageName: null } }, 'cannot_test', /needs a browser/],
  ['current version is not from npm', { wanted: 'github:o/buggy' }, 'cannot_test', /package\.json asks for buggy "github:o\/buggy"/],
  [
    'the project names the extra package, but not a version from npm',
    { reading: { extraPackages: ['helper'] }, alsoWanted: { helper: 'github:o/helper' } },
    'cannot_test',
    /asks for helper "github:o\/helper"/,
  ],
  [
    'no version of the extra package runs on our Node',
    { reading: { extraPackages: ['helper'] }, helper: [{ version: '1.0.0', 'engines.node': '>=999' }] },
    'cannot_test',
    /no stable version of helper on npm runs on our Node/,
  ],
  ['the project does not name the package under test', { reading: { packageName: 'unnamed' } }, 'cannot_test', /asks for unnamed/],
];
for (const [name, options, verdict, reason] of decidedEarly) {
  test(`decided without a probe: ${name}`, async () => {
    const result = await runIn(options);
    assert.equal(result.verdict, verdict);
    assert.match(result.reason, reason);
    assert.ok(!stepsDone().includes('prover'));
  });
}

test('an extra package that the project does not name is a helper, the same one for every version', async () => {
  const probe = `import { readFileSync } from 'node:fs';
    import buggy from 'buggy';
    console.log(readFileSync('package.json', 'utf8'));
    process.exit(buggy.broken ? 1 : 0);`;
  const helper = [{ version: '7.0.0', 'engines.node': '>=18' }, { version: '8.0.0', 'engines.node': '>=999' }];
  const result = await runIn({ reading: { extraPackages: ['helper', 'known'] }, alsoWanted: { known: '1.2.3' }, helper, probe });
  assert.equal(result.verdict, 'healed');
  const looked = events().find(({ event, result: said }) => event === 'step_done' && said.currentFrom !== undefined).result;
  assert.deepEqual(looked.extraPackages, { helper: '7.0.0', known: '1.2.3' });
  assert.deepEqual(looked.currentFrom, { buggy: 'package.json', helper: 'a helper, not from the project', known: 'package.json' });
  const installed = events().filter(({ event }) => event === 'version_tested').map(({ result: { said } }) => JSON.parse(said).dependencies);
  assert.deepEqual(installed, [
    { buggy: '1.0.0', helper: '7.0.0', known: '1.2.3' },
    { buggy: '2.0.0', helper: '7.0.0', known: '1.2.3' },
  ]);
});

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

test('a note that waits too long in all is an error, and its last wait is closed in the log', async (t) => {
  // Each wait takes 25 minutes of 60, so nothing is left for the fourth, however slow the machine is. Only the date is
  // moved: a connection of the test before this one can still have to clear a timer of its own.
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  const onWait = (waits: boolean) => {
    if (waits) t.mock.timers.tick(25 * 60_000);
  };
  Object.assign(context, { noteWaitMs: 60 * 60_000, onWait });
  const result = await runIn({ tirionAlwaysFails: 'You have hit your usage limit' });
  assert.equal(result.verdict, 'error');
  assert.match(result.reason, /the note used up its waiting time/);
  assert.deepEqual(await savedResult(context.store, 'n'), result);
  const names = events().map(({ event }) => event);
  assert.equal(names.filter((name) => name === 'wait').length, 4);
  assert.deepEqual(names.slice(-2), ['wait_end', 'step_failed']);
});

test('a note that is cut off is over only when its running step has ended', async () => {
  const abort = new AbortController();
  const { log } = context;
  const wait = log.wait.bind(log);
  // A step can need a while to stop, such as when Tirion has to be ended first.
  log.wait = async (...about) => {
    try {
      return await wait(...about);
    } finally {
      await sleep(200);
    }
  };
  Object.assign(context, { signal: abort.signal, onWait: () => abort.abort(new Error('the hard limit')) });
  const result = await runIn({ tirionAlwaysFails: 'You have hit your usage limit' });
  const names = events().map(({ event }) => event);
  assert.deepEqual(names.slice(-2), ['wait_end', 'step_failed']);
  assert.equal(result.verdict, 'error');
  assert.match(result.reason, /the hard limit/);
});

test('a request that needs a person is refused and logged', async () => {
  const result = await runIn({ tirionFailsOnce: 'permission request denied: fail-on-ask' });
  assert.equal(result.verdict, 'error');
  assert.match(result.reason, /reader: .*permission request denied/);
  assert.ok(events().some(({ event, result }) => event === 'step_failed' && /permission request denied/.test(result)));
});

test('when the time runs out between two steps, the saved reason still says so', async () => {
  const store = openStore(temp, 'the-run', 'n');
  const abort = new AbortController();
  const append = store.appendCheckpoint.bind(store);
  // The versions step is done and saved, and the next one has not started.
  store.appendCheckpoint = async (save) => {
    if (save.checkpoint.nextNodeIds.includes('prover')) abort.abort(new Error('the note used up its working time'));
    return append(save);
  };
  Object.assign(context, { store, signal: abort.signal });
  const result = await runIn();
  assert.equal(result.verdict, 'error');
  assert.match(result.reason, /used up its working time/);
  assert.ok(events().every(({ event }) => event !== 'step_failed'));
  assert.ok(!stepsDone().includes('prover'));
  assert.deepEqual(await savedResult(openStore(temp, 'the-run', 'n'), 'n'), result);
});

test('a note that takes too long is an error', async () => {
  context.noteMs = 1500;
  const result = await runIn({ probe: 'setInterval(() => {}, 1000);' });
  assert.equal(result.verdict, 'error');
  assert.match(result.reason, /used up its working time/);
  assert.deepEqual(await savedResult(context.store, 'n'), result);
});
