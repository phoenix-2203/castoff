import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, mock, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { HOUR } from '../src/clock.ts';
import { runCrew } from '../src/crew.ts';
import type { CrewOptions } from '../src/crew.ts';
import { createFakeWorld, GOOD_PROBE, UNSURE_PROBE } from './crew-fakes.ts';
import type { FakeWorld } from './crew-fakes.ts';
import { installFakes } from './fakes.ts';
import { madeUpNight } from './made-up-night.ts';
import { readOwnRepo, startSonar } from './own-repo-fake.ts';
import type { FakeSonar } from './own-repo-fake.ts';
import { until } from './until.ts';

const CLI = fileURLToPath(new URL('../src/cli.ts', import.meta.url));
let temp: string;
let root: string;
let world: FakeWorld;
let started: ChildProcess[];
let sonar: FakeSonar;

beforeEach(async () => {
  temp = realpathSync(mkdtempSync(join(tmpdir(), 'castoff-test-')));
  root = join(temp, 'project');
  mkdirSync(root);
  world = createFakeWorld(join(temp, 'world'));
  writeFileSync(join(root, 'notes.json'), JSON.stringify([world.note('first'), world.note('second')]));
  started = [];
  sonar = await startSonar(join(temp, 'world'));
});
afterEach(async () => {
  await sonar.close();
  for (const child of started) killGroup(child);
  rmSync(temp, { recursive: true, force: true });
});

interface Finished {
  code: number | null;
  output: string;
}

/** Starts the real command in its own process group, so that a test can also clean up what it started. */
function start(...args: string[]): { child: ChildProcess; finished: Promise<Finished> } {
  const env = { ...process.env, PATH: world.path, TMPDIR: temp, SONAR_HOST_URL: sonar.url };
  const child = spawn(process.execPath, [CLI, ...args], { cwd: root, env, detached: true });
  started.push(child);
  let output = '';
  child.stdout.on('data', (chunk) => (output += chunk));
  child.stderr.on('data', (chunk) => (output += chunk));
  return { child, finished: new Promise((resolve) => child.on('close', (code) => resolve({ code, output }))) };
}
const castoff = (...args: string[]) => start(...args).finished;

function killGroup(child: ChildProcess): void {
  try {
    process.kill(-child.pid!, 'SIGKILL');
  } catch {
    // Already gone.
  }
}

const STEPS = ['issue', 'reader', 'versions', 'prover', 'install-1.0.0', 'install-2.0.0', 'remover', 'branch', 'pull', 'merge'];
const done = () => world.effects().filter((line) => line.startsWith('done ')).map((line) => line.slice(5));
const logs = () => readdirSync(join(root, 'runs'));
const events = () =>
  readFileSync(join(root, 'runs', logs()[0]!, 'night.jsonl'), 'utf8').trimEnd().split('\n').map((line) => JSON.parse(line));

describe('kill -9 in the middle of the second note', () => {
  for (const step of ['reader', 'prover', 'remover']) {
    test(`during ${step}: no finished step runs twice`, async () => {
      // The first note runs freely, and the second one stops at the step.
      writeFileSync(world.holdFile(step, 2), '');
      const { child, finished } = start('run', '--notes', 'notes.json');
      const startsOf = () => world.effects().filter((line) => line === `start ${step}`).length;
      await until(`the second ${step}`, finished, () => startsOf() === 2);

      const before = STEPS.slice(0, STEPS.indexOf(step));
      assert.deepEqual(done(), [...STEPS, ...before]);
      // Only the crew is killed. The Tirion it started lives on, still held up.
      child.kill('SIGKILL');
      await finished;
      assert.match((await castoff('status')).output, new RegExp(`stopped half way[\\s\\S]*first: healed[\\s\\S]*second: next step is ${step}`));

      writeFileSync(world.holdFile(step, 3), '');
      const again = start('run', '--notes', 'notes.json');
      await until(`${step} started again`, again.finished, () => startsOf() === 3);
      // From here the leftover Tirion would finish too, if the new crew had not stopped it.
      for (const nth of [2, 3]) rmSync(world.holdFile(step, nth));
      const { code, output } = await again.finished;
      assert.equal(code, 0, output);
      assert.match(output, /second: continuing\nsecond: healed/);

      // Each step finished once for each note. Only the step that was cut off started again.
      assert.deepEqual(done(), [...STEPS, ...STEPS]);
      assert.equal(startsOf(), 3);
      assert.equal(world.effects().filter((line) => line.startsWith('start ')).length, 2 * STEPS.length + 1);
      assert.ok(existsSync(join(root, 'runs', logs()[0]!, 'probes/second/removal.patch')));

      assert.equal(logs().length, 1);
      const names = events().map(({ event }) => event);
      assert.deepEqual([names[0], names.at(-1)], ['start', 'stop']);
      assert.equal(names.filter((name) => name === 'resume').length, 1);
      assert.equal(names.filter((name) => name === 'note_resume').length, 1);
    });
  }
});

test('kill -9 between the repair of a probe and the second judging: the repair is not done again', async () => {
  world = createFakeWorld(join(temp, 'world'), { probe: UNSURE_PROBE, secondProbe: GOOD_PROBE });
  writeFileSync(join(root, 'one.json'), JSON.stringify([world.note('first')]));
  writeFileSync(world.holdFile('second-try'), '');
  const { child, finished } = start('run', '--notes', 'one.json');
  await until('the repair', finished, () => world.effects().includes('start second-try'));
  // The repair may finish now, and the second judging stops at its first install.
  writeFileSync(world.holdFile('install-1.0.0'), '');
  rmSync(world.holdFile('second-try'));
  await until('the second judging', finished, () => world.effects().filter((line) => line === 'start install-1.0.0').length === 2);
  killGroup(child);
  await finished;
  assert.match((await castoff('status')).output, /first: next step is judge_again/);

  rmSync(world.holdFile('install-1.0.0'));
  const { code, output } = await castoff('run', '--notes', 'one.json');
  assert.equal(code, 0, output);
  assert.match(output, /first: continuing\nfirst: healed .*\n  second try: the probe was repaired once, at first old exited 2, 2, 2, current exited 2, 2, 2\n/);
  const judged = ['install-1.0.0', 'install-2.0.0'];
  assert.deepEqual(done(), ['issue', 'reader', 'versions', 'prover', ...judged, 'second-try', ...judged, 'remover', 'branch', 'pull', 'merge']);
  assert.equal(world.effects().filter((line) => line === 'start second-try').length, 1);
});

test('kill -9 between two newer versions, after the newest one went first: no version runs twice', async () => {
  const newer = [3, 4, 5, 6, 7, 8, 9, 10].map((major) => `${major}.0.0`);
  const published = { '1.0.0': '2026-01-01T00:00:00Z', '2.0.0': '2026-03-01T00:00:00Z', ...Object.fromEntries(newer.map((version) => [version, '2026-04-01T00:00:00Z'])) };
  world = createFakeWorld(join(temp, 'world'), { published, broken: ['1.0.0', '2.0.0', ...newer.slice(0, -1)] });
  writeFileSync(join(root, 'one.json'), JSON.stringify([world.note('first')]));
  writeFileSync(world.holdFile('install-4.0.0'), '');
  const { child, finished } = start('run', '--notes', 'one.json');
  await until('the third newer version', finished, () => world.effects().includes('start install-4.0.0'));
  killGroup(child);
  await finished;

  rmSync(world.holdFile('install-4.0.0'));
  const { code, output } = await castoff('run', '--notes', 'one.json');
  assert.equal(code, 0, output);
  assert.match(output, /first: continuing\nfirst: update_first /);
  const order = ['1.0.0', '2.0.0', '10.0.0', '3.0.0', '4.0.0', '5.0.0', '6.0.0', '7.0.0'];
  assert.deepEqual(done(), ['issue', 'reader', 'versions', 'prover', ...order.map((version) => `install-${version}`)]);
  assert.deepEqual(events().filter(({ event }) => event === 'version_tested').map(({ result }) => result.version), order);
  assert.match(readFileSync(join(root, 'runs', logs()[0]!, 'morning.md'), 'utf8'), /The first one we tested without the bug is `buggy 10\.0\.0`/);
});

describe('kill -9 after GitHub did it, before the crew could save that', () => {
  for (const step of ['branch', 'pull', 'merge']) {
    test(`${step} is found done and not repeated`, async () => {
      writeFileSync(world.holdAfterFile(step, 2), '');
      const { child, finished } = start('run', '--notes', 'notes.json');
      await until(`the second ${step}`, finished, () => done().filter((name) => name === step).length === 2);
      child.kill('SIGKILL');
      await finished;

      rmSync(world.holdAfterFile(step, 2));
      const { code, output } = await castoff('run', '--notes', 'notes.json');
      assert.equal(code, 0, output);
      assert.match(output, /second: healed[\s\S]*pull\/2, merged, after SonarQube and the GitHub checks passed/);
      assert.deepEqual(done(), [...STEPS, ...STEPS]);
      const { pulls } = readOwnRepo(join(temp, 'world'));
      assert.deepEqual(pulls.map(({ merged }) => merged), [true, true]);
    });
  }
});

describe('someone without the right to push to our repo', () => {
  const TO_REMOVER = STEPS.slice(0, STEPS.indexOf('branch'));
  const args = ['run', '--rehearsal', '--notes', 'notes.json'];
  const count = (effect: string) => world.effects().filter((line) => line === effect).length;
  const noRight = 'the pull request could not be opened: the login that gh uses has no right to push to phoenix-2203/castoff';

  beforeEach(() => {
    rmSync(join(temp, 'world'), { recursive: true });
    world = createFakeWorld(join(temp, 'world'), { mayPush: false });
  });

  /** What there must be at the end, whether the run was killed or not. */
  const checkEnd = ({ code, output }: Finished) => {
    assert.equal(code, 0, output);
    assert.match(output, new RegExp(`second: healed[\\s\\S]*pull request: none, ${noRight}\\nstopped: all notes done\\n`));
    // Every step but the question about the right was done once for each note.
    assert.deepEqual(done().filter((name) => name !== 'rights'), [...TO_REMOVER, ...TO_REMOVER]);
    const { refs, pulls } = readOwnRepo(join(temp, 'world'));
    assert.deepEqual([refs, pulls], [{ main: 'c0' }, []]);

    assert.equal(logs().length, 1);
    const dir = join(root, 'runs', logs()[0]!);
    const report = readFileSync(join(dir, 'morning.md'), 'utf8');
    assert.match(report, /^# Rehearsal: 2 notes got a verdict \(0 errors\) and 2 workarounds can come off\n/);
    for (const id of ['first', 'second']) {
      assert.ok(existsSync(join(dir, 'probes', id, 'probe.mjs')));
      assert.ok(existsSync(join(dir, 'probes', id, 'removal.patch')));
      assert.match(report, new RegExp(`- \`${id}\` has no pull request: ${noRight}\\n`));
    }
    // It is not a limit, so nothing waits, and nothing is looked at again later.
    const names = events().map(({ event }) => event);
    for (const name of ['held_up', 'wait', 'late_result', 'step_failed']) assert.ok(!names.includes(name), name);
  };

  test('the run goes on, and the report says why there is no pull request', async () => {
    checkEnd(await castoff(...args));
    assert.equal(count('done rights'), 2);
  });

  /** When, the hold, the effect and how often it was there by then, and how often GitHub is asked in all. */
  const kills: [string, () => string, string, number, number][] = [
    ['before GitHub answers', () => world.holdFile('rights', 1), 'start rights', 1, 2],
    ['after the answer, before the crew could save it', () => world.holdAfterFile('rights', 1), 'done rights', 1, 3],
    ['in the next note', () => world.holdFile('issue', 2), 'start issue', 2, 2],
  ];
  for (const [when, hold, effect, times, asked] of kills) {
    test(`kill -9 ${when}: the same command goes on, and does no finished step again`, async () => {
      writeFileSync(hold(), '');
      const { child, finished } = start(...args);
      await until(effect, finished, () => count(effect) === times);
      killGroup(child);
      await finished;
      rmSync(hold());

      const again = await castoff(...args);
      assert.match(again.output, /continuing the last run\n/);
      checkEnd(again);
      assert.equal(count('done rights'), asked);
    });
  }
});

test('a new run has its own state, and does the notes again', async () => {
  assert.equal((await castoff('run', '--notes', 'notes.json', '--rehearsal')).code, 0);
  assert.match(logs()[0]!, /^rehearsal-/);
  assert.match(readOwnRepo(join(temp, 'world')).pulls[0]!.title, /^Rehearsal: add probe and patch for first$/);

  const again = await castoff('run', '--notes', 'notes.json');
  assert.match(again.output, /first: healed[\s\S]*main already has this probe and patch[\s\S]*second: healed[\s\S]*stopped: all notes done/);
  assert.equal(logs().length, 2);
  // The report is written at the end, and can be made again from the log.
  const [run] = logs();
  const saved = readFileSync(join(root, 'runs', run!, 'morning.md'), 'utf8');
  assert.match(saved, /2 notes got a verdict \(0 errors\) and 2 workarounds can come off\n/);
  rmSync(join(root, 'runs', run!, 'morning.md'));
  assert.equal((await castoff('report', run!)).code, 0);
  assert.equal(readFileSync(join(root, 'runs', run!, 'morning.md'), 'utf8'), saved);
  assert.equal(done().filter((name) => name === 'prover').length, 4);
  // The files are the same, so there is nothing to merge again.
  assert.equal(done().filter((name) => name === 'pull').length, 2);
  const status = (await castoff('status')).output;
  assert.match(status, /^crew: stopped\n/);
  for (const output of [again.output, status]) {
    assert.match(output, /patch: runs\/[^/]+\/probes\/first\/removal\.patch \(the project's own tests were not run\)/);
  }
});

test('a killed rehearsal is continued by a rehearsal, never by a real run', async () => {
  writeFileSync(world.holdFile('reader'), '');
  const { child, finished } = start('run', '--notes', 'notes.json', '--rehearsal');
  await until('the reader', finished, () => world.effects().includes('start reader'));
  child.kill('SIGKILL');
  await finished;
  rmSync(world.holdFile('reader'));

  const again = await castoff('run', '--notes', 'notes.json', '--rehearsal');
  assert.match(again.output, /continuing the last run\nfirst: continuing/);
  assert.equal(logs().length, 1);
  const real = await castoff('run', '--notes', 'notes.json');
  assert.doesNotMatch(real.output, /continuing/);
  assert.equal(logs().length, 2);
});

test('--retry-errors does only the notes that ended in error again', async () => {
  world = createFakeWorld(join(temp, 'world'), { tirionFailsOnce: 'something broke' });
  assert.match((await castoff('run', '--notes', 'notes.json')).output, /first: error \(reader: .*something broke[\s\S]*second: healed/);
  const before = done();
  const again = await castoff('run', '--notes', 'notes.json', '--retry-errors');
  assert.match(again.output, /continuing the last run\nsecond: healed[\s\S]*first: started\nfirst: healed/);
  assert.deepEqual(done().slice(before.length, before.length + STEPS.length - 3), STEPS.slice(0, -3));
  assert.equal(done().filter((name) => name === 'prover').length, 2);
  assert.equal(logs().length, 1);
});

describe('when a run stops', () => {
  const lines: string[] = [];
  const runHere = async (options: Partial<CrewOptions>) => {
    lines.length = 0;
    const realPath = process.env['PATH'];
    Object.assign(process.env, { PATH: world.path, SONAR_HOST_URL: sonar.url });
    try {
      await runCrew({ root, say: (line) => lines.push(line), ...options });
    } finally {
      process.env['PATH'] = realPath;
      delete process.env['SONAR_HOST_URL'];
    }
  };

  test('it takes no new note after --work-hours, and finishes the one it has', async () => {
    await runHere({ notes: [world.note('first'), world.note('second')], workHours: 1 / 3_600_000 });
    assert.ok(lines.includes('stopped: 2.7777777777777776e-7 hours of working time'));
    assert.deepEqual(done(), STEPS);
  });

  test('--stop-at cuts off the note that is in progress', async () => {
    writeFileSync(world.holdFile('prover'), '');
    const stopAt = new Date(Date.now() + HOUR);
    const running = runHere({ notes: [world.note('first')], stopAt });
    // The limit comes once the step is there, however long that took.
    await until('the prover', running, () => world.effects().includes('start prover'));
    mock.timers.enable({ apis: ['Date'], now: stopAt });
    try {
      await running;
    } finally {
      mock.timers.reset();
    }
    assert.ok(lines.includes('stopped: the hard limit of --stop-at'));
    const names = events().map(({ event }) => event);
    assert.deepEqual(names.slice(-3), ['step_failed', 'cut_off', 'stop']);
    assert.ok(!names.includes('verdict'));
  });

  test('the queue is used without --notes, and the Scout searches while the model is limited', async () => {
    world = createFakeWorld(join(temp, 'world'), { tirionFailsOnce: 'You have hit your usage limit' });
    mkdirSync(join(root, 'notes'));
    writeFileSync(join(root, 'notes/known-case.json'), JSON.stringify([world.note('known')]));
    const queries = [1, 2, 3].map((i) => ({ terms: [`search ${i}`], language: 'TypeScript' }));
    await runHere({ waitMs: 1500, scout: { queries, searchEveryMs: 0 } });
    assert.ok(lines.includes('stopped: all notes done, and every search is done'));
    assert.equal(events().filter(({ role, event }) => role === 'scout' && event === 'step_done').length, 3);
    assert.ok(events().some(({ event, result }) => event === 'verdict' && result.verdict === 'healed'));
  });
});

test('a second crew is refused while the first one runs', async () => {
  writeFileSync(world.holdFile('issue'), '');
  const first = start('run', '--notes', 'notes.json');
  await until('the first step', first.finished, () => world.effects().length > 0);
  const second = await castoff('run', '--notes', 'notes.json');
  assert.equal(second.code, 1);
  assert.match(second.output, new RegExp(`another crew is running \\(process ${first.child.pid}\\)`));
  assert.match((await castoff('status')).output, new RegExp(`running \\(process ${first.child.pid}\\)`));
  assert.deepEqual(world.effects(), ['start issue']);
});

test('a pkill planted in PATH is never run', async () => {
  const planted = join(temp, 'planted-pkill-ran');
  installFakes(join(temp, 'world', 'bin'), {
    pkill: `import { writeFileSync } from 'node:fs';\nwriteFileSync(${JSON.stringify(planted)}, '');`,
  });
  writeFileSync(join(root, 'one.json'), JSON.stringify([world.note('first')]));
  const { code, output } = await castoff('run', '--notes', 'one.json');
  assert.equal(code, 0, output);
  assert.doesNotMatch(output, /could not check for a Tirion left over/);
  assert.ok(!existsSync(planted));
});

test('castoff clock reads a run from its log alone, and only from the runs folder', async () => {
  const save = (dir: string, night: Parameters<typeof madeUpNight>[0]) => {
    mkdirSync(join(root, dir), { recursive: true });
    writeFileSync(join(root, dir, 'night.jsonl'), madeUpNight(night).map((line) => `${JSON.stringify(line)}\n`).join(''));
  };
  save('runs/good', [{ work: 400 }]);
  save('elsewhere', [{ work: 400 }]);
  symlinkSync(join(root, 'elsewhere'), join(root, 'runs/link'));
  for (const name of ['good', 'runs/good']) {
    const { code, output } = await castoff('clock', name);
    assert.equal(code, 0, output);
    assert.match(output, /^start: 2026-12-22 21:00:00 UTC\n[\s\S]*\nPASS: .* is 6 h 40 min/);
  }
  for (const name of ['../elsewhere', 'link', '.']) assert.match((await castoff('clock', name)).output, /not a run in the runs folder/);
});

test('takes no new note when the disk is nearly full', async () => {
  const lines: string[] = [];
  await runCrew({ root, notes: [world.note('first')], say: (line) => lines.push(line), freeBytes: () => 3 * 1024 ** 3 });
  assert.ok(lines.includes('stopped: less than 4 GB of free disk (3.0 GB)'));
  assert.match(events().at(-1).result.reason, /less than 4 GB/);
  assert.deepEqual(world.effects(), []);
});

test('bad commands and bad notes files say what is wrong', async () => {
  assert.match((await castoff('status')).output, /no crew has run here yet/);
  for (const args of [[], ['run', 'now'], ['dance'], ['status', '--notes', 'notes.json'], ['clock']]) {
    const { code, output } = await castoff(...args);
    assert.equal(code, 1);
    assert.match(output, /Usage:/);
  }
  assert.match((await castoff('run', '--stop-at', '25:00')).output, /not a time such as 07:30: 25:00/);
  assert.match((await castoff('run', '--work-hours', 'long')).output, /--work-hours must be a number above 0/);
  writeFileSync(join(root, 'bad.json'), '[{}]');
  assert.match((await castoff('run', '--notes', 'bad.json')).output, /note 1 has a bad id/);
  writeFileSync(join(temp, 'outside.json'), JSON.stringify([world.note('first')]));
  const outside = await castoff('run', '--notes', '../outside.json');
  assert.equal(outside.code, 1);
  assert.match(outside.output, /must be inside the project folder/);
  assert.ok(!existsSync(join(root, '.castoff')));
});
