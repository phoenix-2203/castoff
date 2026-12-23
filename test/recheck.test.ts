import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { appendFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import type { LogLine } from '../src/clock.ts';
import { chooseStart } from '../src/recheck.ts';
import { readStories } from '../src/stories.ts';
import { createFakeWorld, GOOD_PROBE, UNSURE_PROBE } from './crew-fakes.ts';
import type { FakeWorld, FakeWorldOptions } from './crew-fakes.ts';
import { startSonar } from './own-repo-fake.ts';
import type { FakeSonar } from './own-repo-fake.ts';

const CLI = fileURLToPath(new URL('../src/cli.ts', import.meta.url));
let temp: string;
let root: string;
let world: FakeWorld;
let sonar: FakeSonar;
let started: ChildProcess[];

beforeEach(() => {
  temp = realpathSync(mkdtempSync(join(tmpdir(), 'castoff-test-')));
  root = join(temp, 'project');
  mkdirSync(root);
  started = [];
});
afterEach(async () => {
  for (const child of started) child.kill('SIGKILL');
  await sonar.close();
  rmSync(temp, { recursive: true, force: true, maxRetries: 5 });
});

/** The project meets another world: other versions on npm, and its own list of what was done. */
async function enter(options: FakeWorldOptions): Promise<void> {
  if (world !== undefined && sonar !== undefined) await sonar.close();
  const dir = join(temp, `world-${readdirSync(temp).length}`);
  world = createFakeWorld(dir, options);
  sonar = await startSonar(dir);
}

function start(...args: string[]): { child: ChildProcess; finished: Promise<{ code: number | null; output: string }> } {
  const env = { ...process.env, PATH: world.path, TMPDIR: temp, SONAR_HOST_URL: sonar.url };
  const child = spawn(process.execPath, [CLI, ...args], { cwd: root, env });
  started.push(child);
  let output = '';
  child.stdout.on('data', (chunk) => (output += chunk));
  child.stderr.on('data', (chunk) => (output += chunk));
  return { child, finished: new Promise((resolve) => child.on('close', (code) => resolve({ code, output }))) };
}

async function castoff(...args: string[]): Promise<string> {
  const { code, output } = await start(...args).finished;
  assert.equal(code, 0, output);
  return output;
}

async function until(what: string, ready: () => boolean): Promise<void> {
  for (let waited = 0; !ready(); waited += 20) {
    if (waited > 30_000) throw new Error(`timed out waiting for ${what}. Side effects: ${world.effects()}`);
    await sleep(20);
  }
}

const runs = () => readdirSync(join(root, 'runs')).sort((a, b) => (a < b ? -1 : 1));
const logOf = (run: string): LogLine[] =>
  readFileSync(join(root, 'runs', run, 'night.jsonl'), 'utf8').trimEnd().split('\n').map((line) => JSON.parse(line));
const done = () => world.effects().filter((line) => line.startsWith('done ')).map((line) => line.slice(5));
const reportOf = (run: string) => readFileSync(join(root, 'runs', run, 'morning.md'), 'utf8');

/** Every file under a folder, with its text and when it was last written. */
function snapshot(dir: string): Record<string, string> {
  const files = readdirSync(dir, { recursive: true, encoding: 'utf8' }).filter((path) => statSync(join(dir, path)).isFile());
  return Object.fromEntries(files.sort((a, b) => (a < b ? -1 : 1)).map((path) => [path, `${statSync(join(dir, path)).mtimeMs} ${readFileSync(join(dir, path), 'latin1')}`]));
}

/** Does these notes in a first run. Returns the name of that run. */
async function firstRun(ids: readonly string[], options: FakeWorldOptions): Promise<string> {
  await enter(options);
  writeFileSync(join(root, 'notes.json'), JSON.stringify(ids.map((id) => world.note(id))));
  await castoff('run', '--notes', 'notes.json');
  return runs()[0]!;
}

const day = (date: string) => `2026-${date}T00:00:00Z`;
/** The version of the closing day has the fix already, and 1.0.0 is not known yet. */
const NOT_YET = { '1.1.0': day('01-15'), '2.0.0': day('03-01') };
const WITH_BUG = { '1.0.0': day('01-01'), ...NOT_YET };

describe('castoff recheck', () => {
  test('starts at the Judge with the saved probe, goes on to the pull request, and leaves the first run as it was', async () => {
    const first = await firstRun(['one', 'two'], { published: NOT_YET, broken: [] });
    assert.match(reportOf(first), /^# 2 notes got a verdict \(0 errors\) and 0 workarounds can come off/);
    // The second note was healed as far as the log says, so it is left out.
    const log = join(root, 'runs', first, 'night.jsonl');
    const lines = logOf(first).map((line) => (line.noteId === 'two' && line.event === 'verdict' ? { ...line, result: { ...Object(line.result), verdict: 'healed' } } : line));
    writeFileSync(log, lines.map((line) => `${JSON.stringify(line)}\n`).join(''));
    const folders = [join(root, 'runs', first), join(root, '.castoff/runs', first)];
    const before = folders.map(snapshot);

    await enter({ published: WITH_BUG, broken: ['1.0.0'] });
    const output = await castoff('recheck', first);
    assert.match(output, /notes done again: 1, left out: 1\n[\s\S]*one: started\none: healed/);
    // No Reader and no Prover.
    assert.deepEqual(done(), ['issue', 'versions', 'install-1.1.0', 'install-2.0.0', 'install-1.0.0', 'remover', 'branch', 'pull', 'merge']);
    assert.deepEqual(folders.map(snapshot), before);

    const [, second] = runs();
    assert.match(second!, /^\d{4}-\d\d-\d\dT/);
    assert.equal(readFileSync(join(root, 'runs', second!, 'probes/one/probe.mjs'), 'utf8'), GOOD_PROBE);
    assert.deepEqual((logOf(second!)[0]!.result as { recheck: object }).recheck, {
      ...{ run: first, leftOut: 1, before: { not_reproduced: 1 }, leftOutBefore: { healed: 1 } },
    });
    const report = reportOf(second!);
    assert.ok(report.startsWith(`# Recheck of \`${first}\`: 1 note got a verdict (0 errors) and 1 workaround can come off\n`));
    assert.match(report, /\| `healed` \| 0 \| 1 \| 1 \|\n[\s\S]*\| `not_reproduced` \| 1 \| 0 \| 0 \|/);
    assert.match(report, /The bug is in `buggy 1\.0\.0`/);
  });

  test('killed between two versions, it goes on with the next version, and only as a recheck of the same run', async () => {
    const first = await firstRun(['one'], { published: NOT_YET, broken: [] });
    await enter({ published: WITH_BUG, broken: ['1.0.0'] });
    writeFileSync(world.holdFile('install-1.0.0'), '');
    const { child, finished } = start('recheck', first);
    await until('the third version', () => world.effects().includes('start install-1.0.0'));
    child.kill('SIGKILL');
    await finished;
    const before = snapshot(join(root, 'runs', first));
    assert.deepEqual(done(), ['issue', 'versions', 'install-1.1.0', 'install-2.0.0']);

    // The npm that was held up goes on as well now, and it must not matter.
    rmSync(world.holdFile('install-1.0.0'));
    const output = await castoff('recheck', first);
    assert.match(output, /continuing the last run\none: continuing\none: healed/);
    for (const step of ['issue', 'versions', 'install-1.1.0', 'install-2.0.0', 'remover', 'merge']) {
      assert.equal(done().filter((name) => name === step).length, 1, step);
    }
    assert.equal(world.effects().filter((line) => line === 'start install-1.0.0').length, 2);
    assert.equal(runs().length, 2);
    const tested = logOf(runs()[1]!).filter(({ event }) => event === 'version_tested');
    assert.deepEqual(tested.map(({ result }) => (result as { version: string }).version), ['1.1.0', '2.0.0', '1.0.0']);
    assert.deepEqual(snapshot(join(root, 'runs', first)), before);
  });

  test('a note that was stopped by an extra package is done from the start, now with a helper', async () => {
    const reading = { extraPackages: ['helper'] };
    const first = await firstRun(['one'], { reading, helper: [{ version: '1.0.0', 'engines.node': '>=999' }] });
    assert.match(reportOf(first), /`cannot_test` \| 1/);
    await enter({ reading, helper: '1.0.0' });
    assert.match(await castoff('recheck', first), /one: healed/);
    assert.deepEqual(done().slice(0, 4), ['issue', 'reader', 'versions', 'prover']);
    assert.match(reportOf(runs()[1]!), /Tested together with `helper 1\.0\.0` \(a helper, not from the project\)/);
  });

  test('a repair is still due for a probe that never had one, and only then does the Prover take part', async () => {
    // It worked on neither version, and as the log of the first run has it, nobody tried a repair.
    const first = await firstRun(['one', 'two'], { probe: UNSURE_PROBE });
    const log = join(root, 'runs', first, 'night.jsonl');
    const lines = logOf(first).map((line) => (line.noteId === 'one' && line.event === 'verdict' ? { ...line, result: { ...Object(line.result), secondTry: null } } : line));
    writeFileSync(log, lines.map((line) => `${JSON.stringify(line)}\n`).join(''));
    await enter({ secondProbe: GOOD_PROBE });
    const output = await castoff('recheck', first);
    assert.match(output, /one: healed[\s\S]*two: could_not_tell/);
    assert.equal(done().filter((name) => name === 'second-try').length, 1);
    assert.ok(!done().includes('prover'));

    // A recheck can be rechecked too: what the Reader said is still known.
    await enter({ published: WITH_BUG });
    assert.match(await castoff('recheck', runs()[1]!), /two: could_not_tell/);
    assert.ok(!done().includes('reader') && !done().includes('second-try'));

    // Another run than a recheck of the same one starts anew.
    const all = runs().length;
    assert.doesNotMatch(await castoff('run', '--notes', 'notes.json', '--retry-errors'), /continuing/);
    assert.equal(runs().length, all + 1);
  });

  test('with --notes it does only those, in the order of the run, and names the ones it cannot do', async () => {
    const first = await firstRun(['one', 'two', 'three', 'four'], { published: NOT_YET, broken: [] });
    // The third note was healed as far as the log says, so a recheck cannot do it again.
    const lines = logOf(first).map((line) => (line.noteId === 'three' && line.event === 'verdict' ? { ...line, result: { ...Object(line.result), verdict: 'healed' } } : line));
    writeFileSync(join(root, 'runs', first, 'night.jsonl'), lines.map((line) => `${JSON.stringify(line)}\n`).join(''));
    const before = snapshot(join(root, 'runs', first));
    await enter({ published: WITH_BUG, broken: ['1.0.0'] });
    writeFileSync(join(root, 'some.json'), JSON.stringify(['elsewhere', 'three', 'two', 'one'].map((id) => world.note(id))));

    const output = await castoff('recheck', first, '--notes', 'some.json');
    assert.match(output, /^left out, not in that run: elsewhere\nleft out, a recheck cannot do them again: three\nrecheck of \S+: notes done again: 2, left out: 2\n/);
    assert.match(output, /one: started\none: healed[\s\S]*two: started\ntwo: healed/);
    assert.doesNotMatch(output, /(?:three|four|elsewhere): started/);
    const second = runs()[1]!;
    assert.deepEqual((logOf(second)[0]!.result as { recheck: object }).recheck, {
      ...{ run: first, leftOut: 2, before: { not_reproduced: 2 }, leftOutBefore: { healed: 1, not_reproduced: 1 } },
      ...{ notInRun: ['elsewhere'], cannotDoAgain: ['three'] },
    });
    assert.match(reportOf(second), /This run does 2 notes of the run `\S+` again\. 2 notes were left out/);
    assert.deepEqual(snapshot(join(root, 'runs', first)), before);
  });

  test('says what is wrong with a run that cannot be rechecked', async () => {
    const first = await firstRun(['one'], {});
    const refused = async (...args: string[]) => {
      const { code, output } = await start('recheck', ...args).finished;
      assert.equal(code, 1);
      return output;
    };
    assert.match(await refused(first), /no note of the run \S+ can be done again/);
    assert.match(await refused('../runs'), /not a run in the runs folder/);
    // The same checks as for castoff run --notes.
    assert.match(await refused(first, '--notes', 'notes.json'), /cannot do them again: one\nno note of the run \S+ can be done again/);
    writeFileSync(join(root, 'bad.json'), '[{}]');
    assert.match(await refused(first, '--notes', 'bad.json'), /note 1 has a bad id/);
    cpSync(join(root, 'notes.json'), join(temp, 'outside.json'));
    assert.match(await refused(first, '--notes', '../outside.json'), /must be inside the project folder/);
    cpSync(join(root, 'runs', first), join(root, 'runs/killed'), { recursive: true });
    appendFileSync(join(root, 'runs/killed/night.jsonl'), `${JSON.stringify({ time: day('12-24'), noteId: null, role: null, event: 'resume', result: null })}\n`);
    assert.match(await refused('killed'), /the run killed is not finished/);
    assert.equal(runs().length, 2);
    assert.ok(!existsSync(join(root, 'runs/killed/review.jsonl')));
  });
});

describe('chooseStart', () => {
  const lines = (verdict: string, currentFrom: object = { buggy: 'package.json' }, secondTry: object | null = null): LogLine[] => {
    const looked = { packageName: 'buggy', versions: { old: '1.0.0', current: '2.0.0' }, extraPackages: {}, currentFrom };
    const events = [
      { event: 'note_start', result: { repo: 'o/r', path: 'a.js', url: 'u' } },
      { role: 'historian', event: 'step_done', result: { commit: 'abc', fixedAt: day('02-01') } },
      { role: 'reader', event: 'step_done', result: 'the answer' },
      { role: 'historian', event: 'step_done', result: looked },
      { event: 'verdict', result: { verdict, secondTry } },
    ];
    return events.map((event) => ({ time: day('12-22'), noteId: 'n', role: null, ...event }));
  };
  const choose = (all: LogLine[], probe: string | null = 'probe') => chooseStart(readStories(all)[0]!, probe);

  test('a saved probe with a verdict that can change starts at the Judge, with what the first run knew', () => {
    for (const verdict of ['not_reproduced', 'could_not_tell', 'error', 'still_broken']) {
      assert.deepEqual(choose(lines(verdict)), {
        ...{ probe: 'probe', reading: 'the answer', commit: 'abc', current: '2.0.0', extraPackages: {} },
        ...{ currentFrom: { buggy: 'package.json' }, hadRepair: false },
      });
      assert.equal(choose(lines(verdict), null), null);
    }
    assert.equal(Object(choose(lines('could_not_tell', undefined, { says: 'x' }))).hadRepair, true);
  });

  test('all others are left out', () => {
    for (const verdict of ['healed', 'update_first', 'flaky', 'not_a_workaround', 'not_fixed_upstream']) assert.equal(choose(lines(verdict)), null, verdict);
    assert.equal(choose(lines('error').slice(0, -1)), null);
  });

  test('of cannot_test, only the ones that an extra package stopped', () => {
    assert.equal(choose(lines('cannot_test'), null), 'from the start');
    // The package under test itself had no version, or a browser is needed.
    assert.equal(choose(lines('cannot_test', {}), null), null);
  });
});
