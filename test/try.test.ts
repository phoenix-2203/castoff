import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { TryLog } from '../src/try-log.ts';
import type { Try } from '../src/try-log.ts';
import type { CheckReport } from '../src/try-report.ts';
import { tryRun } from '../src/try.ts';
import type { TryOptions } from '../src/try.ts';
import { readOnlyFile } from '../src/unzip.ts';
import { installFakes } from './fakes.ts';
import { zipOf } from './zip.ts';

const COMMIT = 'a'.repeat(40);
const REVIEWED = 'b'.repeat(40);
const MAIN = 'c'.repeat(40);
const COUNTS = { before: { passed: 3, failed: 0, skipped: 1 }, after: { passed: 4, failed: 0, skipped: 0 } };
const PASSED: CheckReport = { kind: 'tests', what: 'the tests in a.test.ts, with jest', status: 'passed', why: null, problems: [], problemCount: 0, counts: COUNTS };
const FAILED: CheckReport = { ...PASSED, status: 'failed', problems: ['"it works" fails'], problemCount: 1 };

/** What the job of a note leaves. */
interface Plan {
  /** Changes to a good report, or a text instead of one. Null for no artifact at all. */
  report?: object | string | null;
  /** Instead of the real size. */
  size?: number;
  /** The job never ends. */
  hangs?: boolean;
}

let temp: string;
let root: string;
let said: string[];
let path: string;
const world = () => join(temp, 'world');
const runDir = () => join(root, 'runs/night');

beforeEach(() => {
  temp = realpathSync(mkdtempSync(join(tmpdir(), 'castoff-test-')));
  root = join(temp, 'project');
  said = [];
});
afterEach(() => rmSync(temp, { recursive: true, force: true, maxRetries: 5 }));

const patchOf = (note: string) => `patch of ${note}\n`;

/** A finished run with these healed notes, and a fake GitHub that has a job for each one that is asked for. */
function makeWorld(plans: Record<string, Plan>, { notOnMain = [] as string[], stops = true } = {}): void {
  mkdirSync(join(world(), 'jobs'), { recursive: true });
  const lines: object[] = [{ event: 'start', result: {} }];
  for (const note of Object.keys(plans)) {
    mkdirSync(join(runDir(), 'probes', note), { recursive: true });
    writeFileSync(join(runDir(), 'probes', note, 'removal.patch'), patchOf(note));
    lines.push(
      { noteId: note, event: 'note_start', result: { repo: 'o/project', path: 'a.test.ts', url: 'https://github.com/dep/buggy/issues/7' } },
      { noteId: note, role: 'historian', event: 'step_done', result: { fixedAt: '2026-02-01T00:00:00Z', commit: COMMIT } },
      { noteId: note, event: 'verdict', result: { verdict: 'healed', reason: 'made up', patch: `runs/night/probes/${note}/removal.patch`, remarks: null, gate: null } },
    );
  }
  if (stops) lines.push({ event: 'stop', result: { reason: 'all notes done' } });
  const empty = { time: '2026-12-22T21:00:00.000Z', noteId: null, role: null, result: null };
  writeFileSync(join(runDir(), 'night.jsonl'), lines.map((line) => `${JSON.stringify({ ...empty, ...line })}\n`).join(''));
  const onMain = Object.keys(plans).filter((note) => !notOnMain.includes(note)).map((note) => [`probes/${note}/removal.patch`, patchOf(note)]);
  writeFileSync(join(world(), 'plans.json'), JSON.stringify(plans));

  const gh = `import fs from 'node:fs';
    import { zipOf } from ${JSON.stringify(new URL('zip.ts', import.meta.url).href)};
    const dir = ${JSON.stringify(world())};
    const plans = JSON.parse(fs.readFileSync(dir + '/plans.json', 'utf8'));
    const path = decodeURIComponent(process.argv[3]).replace('repos/phoenix-2203/castoff/', '');
    const answer = (value) => { process.stdout.write(typeof value === 'string' ? value : JSON.stringify(value)); process.exit(0); };
    const fail = (message) => { console.error(message); process.exit(1); };
    const jobs = () => fs.readdirSync(dir + '/jobs').map((name) => JSON.parse(fs.readFileSync(dir + '/jobs/' + name, 'utf8')));
    const show = ({ id, inputs }) => {
      const isDone = !plans[inputs.note].hangs && !fs.existsSync(dir + '/hold');
      const html_url = 'https://github.com/phoenix-2203/castoff/actions/runs/' + id;
      return { id, display_title: 'try ' + inputs.key, status: isDone ? 'completed' : 'in_progress', conclusion: isDone ? 'success' : null, html_url };
    };
    const jobIn = (pattern) => {
      const id = pattern.exec(path)?.[1];
      return id === undefined ? undefined : jobs().find((job) => job.id === Number(id));
    };
    if (path === 'git/ref/heads/main') answer({ object: { sha: ${JSON.stringify(MAIN)} } });
    const file = /^contents\\/(.+)\\?ref=${MAIN}$/.exec(path)?.[1];
    if (file !== undefined) {
      const files = ${JSON.stringify(Object.fromEntries(onMain))};
      files[file] === undefined ? fail('gh: Not Found (HTTP 404)') : answer(files[file]);
    }
    if (path === 'actions/workflows/try-patch.yml/dispatches') {
      const { ref, inputs } = JSON.parse(fs.readFileSync(0, 'utf8'));
      if (fs.existsSync(dir + '/limit')) {
        fs.rmSync(dir + '/limit');
        fail('gh: You have exceeded a secondary rate limit (HTTP 403)');
      }
      const id = parseInt(inputs.key.slice(0, 8), 16);
      fs.appendFileSync(dir + '/effects.log', 'job ' + ref + ' ' + inputs.note + '\\n');
      // Whole or not at all, because other calls read these files at the same time.
      fs.writeFileSync(dir + '/new-' + inputs.key, JSON.stringify({ id, inputs }));
      fs.renameSync(dir + '/new-' + inputs.key, dir + '/jobs/' + inputs.key);
      const running = jobs().filter((job) => !fs.existsSync(dir + '/read-' + job.id)).length;
      fs.appendFileSync(dir + '/running.log', running + '\\n');
      while (fs.existsSync(dir + '/hold-answer')) await new Promise((r) => setTimeout(r, 20));
      answer('');
    }
    if (path.startsWith('actions/workflows/try-patch.yml/runs?')) answer({ workflow_runs: jobs().map(show) });
    const looked = jobIn(/^actions\\/runs\\/(\\d+)$/);
    if (looked) answer(show(looked));
    const ended = jobIn(/^actions\\/runs\\/(\\d+)\\/artifacts$/);
    if (ended) {
      const { report, size = 500 } = plans[ended.inputs.note];
      fs.writeFileSync(dir + '/read-' + ended.id, '');
      answer({ artifacts: report === null ? [] : [{ id: ended.id, name: 'try-result', size_in_bytes: size, expired: false }] });
    }
    const packed = jobIn(/^actions\\/artifacts\\/(\\d+)\\/zip$/);
    if (packed) {
      const { report } = plans[packed.inputs.note];
      const good = { ...packed.inputs, problem: null, node: 'v24.1.0', installedWith: 'npm', checks: [${JSON.stringify(PASSED)}] };
      fs.writeSync(1, zipOf(typeof report === 'string' ? report : JSON.stringify({ ...good, ...report })));
      process.exit(0);
    }
    fail('fake gh does not know ' + path);`;
  path = installFakes(join(world(), 'bin'), { gh });
}

const log = (name: string) => (existsSync(join(world(), name)) ? readFileSync(join(world(), name), 'utf8').trimEnd().split('\n') : []);
const started = () => log('effects.log');
const tries = (): Try[] => [...new TryLog(runDir()).read()!.values()];

async function tryNow(options: Partial<TryOptions> = {}): Promise<Record<string, Try>> {
  const realPath = process.env['PATH'];
  process.env['PATH'] = path;
  try {
    await tryRun({ root, run: 'night', say: (line) => said.push(line), waitMs: 10, pollMs: 10, ...options });
  } finally {
    process.env['PATH'] = realPath;
  }
  return Object.fromEntries(tries().map((one) => [one.noteId, one]));
}

async function until(what: string, ready: () => boolean): Promise<void> {
  for (let waited = 0; !ready(); waited += 20) {
    if (waited > 30_000) throw new Error(`timed out waiting for ${what}`);
    await sleep(20);
  }
}

test('each of the three results, with what ran and why', async () => {
  makeWorld({
    good: {},
    bad: { report: { checks: [FAILED] } },
    stuck: { report: { checks: [], problem: 'the install with npm failed: E404' } },
    idle: { report: { checks: [{ ...PASSED, status: 'not_run', why: 'no test passes before the patch', counts: null }] } },
  });
  const { good, bad, stuck, idle } = await tryNow();
  assert.deepEqual([good!.result, good!.reasons, good!.commit, good!.ours], ['passed', [], COMMIT, MAIN]);
  assert.match(good!.job!, /actions\/runs\/\d+$/);
  assert.deepEqual(good!.report!.checks, [PASSED]);
  assert.deepEqual([bad!.result, bad!.reasons], ['failed', ['the tests in a.test.ts, with jest: "it works" fails']]);
  assert.deepEqual([stuck!.result, stuck!.reasons], ['could_not_try', ['the install with npm failed: E404']]);
  assert.equal(idle!.result, 'could_not_try');
  assert.match(idle!.reasons.join(), /no check of the project works before the patch,.*no test passes before the patch/);
  const at = said.indexOf('passed: 1');
  assert.deepEqual(said.slice(at, at + 3), ['passed: 1', 'failed: 1', 'could_not_try: 2']);
  const line = 'good: passed (Ran: the tests in a.test.ts, with jest (before: 3 passed, 0 failed, 1 skipped. With the patch: 4 passed, 0 failed, 0 skipped))';
  assert.ok(said.includes(line), said.join('\n'));
  // Nothing is left to go on with, and a second start does nothing again.
  assert.deepEqual(readdirSync(join(root, '.castoff/tries/night')), []);
  await tryNow();
  assert.equal(started().length, 4);
});

test('a result that is missing, too large or not what it should be is could_not_try', async () => {
  makeWorld({
    missing: { report: null },
    large: { size: 5_000_000 },
    // It says that it is small, and is not.
    bomb: { report: 'x'.repeat(3_000_000) },
    text: { report: '<html>' },
    other: { report: { commit: 'd'.repeat(40) } },
    odd: { report: { checks: [{ ...PASSED, status: 'splendid' }] } },
  });
  const all = await tryNow();
  assert.deepEqual(new Set(Object.values(all).map(({ result }) => result)), new Set(['could_not_try']));
  const reason = (id: string) => all[id]!.reasons.join();
  assert.equal(reason('missing'), 'the job left no result (it ended as success)');
  assert.equal(reason('large'), 'the result of the job is too large (5000000 bytes)');
  assert.match(reason('bomb'), /too large when unpacked/);
  assert.match(reason('text'), /not what it should be \(not JSON\)/);
  assert.match(reason('other'), /it is about another commit/);
  assert.match(reason('odd'), /kind or status of a check/);
});

test('never more than 4 jobs at a time', async () => {
  makeWorld(Object.fromEntries(Array.from({ length: 9 }, (_, i) => [`note-${i}`, {}])));
  // No job ends before there are as many as there can be.
  writeFileSync(join(world(), 'hold'), '');
  const trying = tryNow();
  await until('the first jobs', () => log('running.log').length === 4);
  rmSync(join(world(), 'hold'));
  await trying;
  assert.equal(started().length, 9);
  assert.equal(Math.max(...log('running.log').map(Number)), 4);
});

test('only patches that are on main are tried, at the commit that the review names', async () => {
  makeWorld({ one: {}, two: {} }, { notOnMain: ['two'] });
  const review = { time: '2026-12-23T09:00:00.000Z', noteId: 'one', result: 'could_not_review', reasons: ['x'], commit: REVIEWED, facts: null, answers: null };
  writeFileSync(join(runDir(), 'review.jsonl'), `${JSON.stringify(review)}\n`);
  const before = readFileSync(join(runDir(), 'night.jsonl'), 'utf8');
  const all = await tryNow();
  assert.deepEqual(Object.keys(all), ['one']);
  assert.equal(all['one']!.commit, REVIEWED);
  assert.deepEqual(started(), ['job main one']);
  assert.ok(said.includes('left out, main does not have this patch: two'));
  assert.equal(readFileSync(join(runDir(), 'night.jsonl'), 'utf8'), before);
});

test('a limit is waited for, and a job that never ends is given up', async () => {
  makeWorld({ one: {} });
  writeFileSync(join(world(), 'limit'), '');
  assert.equal((await tryNow({ findMs: 0 }))['one']!.result, 'passed');
  assert.ok(said.includes('one: waiting (usage or rate limit)'));
  assert.equal(started().length, 1);

  rmSync(world(), { recursive: true });
  rmSync(runDir(), { recursive: true });
  makeWorld({ one: { hangs: true } });
  assert.deepEqual((await tryNow({ jobMs: 1500 }))['one']!.reasons, ['the note used up its working time']);
});

test('a run that is not finished is refused', async () => {
  makeWorld({ one: {} }, { stops: false });
  await assert.rejects(tryNow(), /the run night is not finished/);
  assert.deepEqual(started(), []);
});

describe('kill -9 never starts a job twice', () => {
  /** The command in a process of its own, with short waits. */
  const start = (findMs: number) => {
    const file = join(temp, 'start.ts');
    const source = JSON.stringify(new URL('../src/try.ts', import.meta.url).href);
    writeFileSync(file, `import { tryRun } from ${source};\nawait tryRun({ root: process.cwd(), run: 'night', say: console.log, pollMs: 20, findMs: ${findMs} });\n`);
    const child = spawn(process.execPath, [file], { cwd: root, env: { ...process.env, PATH: path } });
    let output = '';
    child.stdout.on('data', (chunk) => (output += chunk));
    child.stderr.on('data', (chunk) => (output += chunk));
    return { child, finished: new Promise<string>((resolve) => child.on('close', () => resolve(output))) };
  };
  const saved = () => JSON.parse(readFileSync(join(root, '.castoff/tries/night/one.json'), 'utf8'));

  test('between starting a job and reading its result', async () => {
    makeWorld({ one: {} });
    writeFileSync(join(world(), 'hold'), '');
    const { child, finished } = start(60_000);
    await until('the job', () => started().length === 1 && saved().job !== null);
    child.kill('SIGKILL');
    await finished;
    assert.ok(!existsSync(join(runDir(), 'tries.jsonl')));
    rmSync(join(world(), 'hold'));
    assert.match(await start(60_000).finished, /^one: started\npassed: 1\nfailed: 0\ncould_not_try: 0\none: passed /);
    assert.deepEqual(started(), ['job main one']);
  });

  test('after GitHub got the request, before its answer', async () => {
    makeWorld({ one: {} });
    writeFileSync(join(world(), 'hold-answer'), '');
    const { child, finished } = start(60_000);
    await until('the request', () => started().length === 1);
    child.kill('SIGKILL');
    rmSync(join(world(), 'hold-answer'));
    await finished;
    assert.deepEqual([saved().isAccepted, saved().job], [false, null]);
    assert.match(await start(60_000).finished, /one: passed /);
    assert.deepEqual(started(), ['job main one']);
  });

  test('and a request that never arrived is sent again', async () => {
    makeWorld({ one: {} });
    mkdirSync(join(root, '.castoff/tries/night'), { recursive: true });
    const inputs = { key: '0123456789abcdef', repo: 'o/project', commit: COMMIT, note: 'one', ours: MAIN };
    const state = { inputs, askedAt: new Date().toISOString(), isAccepted: false, job: null };
    writeFileSync(join(root, '.castoff/tries/night/one.json'), JSON.stringify(state));
    assert.match(await start(200).finished, /one: passed /);
    assert.deepEqual(started(), ['job main one']);
    assert.equal(tries()[0]!.report!.key, inputs.key);
  });
});

describe('the archive of a result', () => {
  const read = (zip: Buffer) => () => readOnlyFile(zip, 'result.json', 1000);

  test('is read in memory, when it has exactly the one file', () => {
    assert.equal(read(zipOf('hello'))(), 'hello');
  });

  test('is refused when it is anything else', () => {
    assert.throws(read(zipOf('hello', { name: '../../evil' })), /another file/);
    assert.throws(read(zipOf('hello', { files: 2 })), /not exactly one file/);
    assert.throws(read(zipOf('x'.repeat(100_000))), /too large when unpacked/);
    assert.throws(read(Buffer.from('no zip')), /no list of files/);
    assert.throws(read(Buffer.alloc(0)), /no list of files/);
    const elsewhere = zipOf('hello');
    elsewhere.writeUInt32LE(4_000_000_000, elsewhere.length - 6);
    assert.throws(read(elsewhere), /it cannot be unpacked/);
    const broken = zipOf('hello');
    broken.fill(0xff, 41, 46);
    assert.throws(read(broken), /it cannot be unpacked/);
  });
});
