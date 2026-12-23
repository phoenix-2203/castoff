import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { appendFileSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { afterEach, beforeEach, mock, test } from 'node:test';
import { NightLog } from '../src/night-log.ts';

const MINUTE = 60_000;
let runsDir: string;

beforeEach(() => {
  runsDir = mkdtempSync(join(tmpdir(), 'castoff-test-'));
  mock.timers.enable({ apis: ['setInterval', 'Date'], now: Date.parse('2026-12-22T22:00:00.000Z') });
});

afterEach(() => {
  mock.timers.reset();
  rmSync(runsDir, { recursive: true, force: true });
});

const linesOf = (log: NightLog) => readFileSync(log.file, 'utf8').trimEnd().split('\n');
const eventsOf = (log: NightLog) => linesOf(log).map((line) => JSON.parse(line).event);

test('writes one JSON line per event under the start time', () => {
  const log = NightLog.start(runsDir);
  mock.timers.tick(1000);
  log.write({ noteId: 'mui-1', role: 'judge', event: 'verdict', result: 'healed\nreally' });
  log.stop();

  assert.equal(relative(runsDir, log.file), join('2026-12-22T22-00-00.000Z', 'night.jsonl'));
  assert.deepEqual(linesOf(log).map((line) => JSON.parse(line)), [
    { time: '2026-12-22T22:00:00.000Z', noteId: null, role: null, event: 'start', result: null },
    { time: '2026-12-22T22:00:01.000Z', noteId: 'mui-1', role: 'judge', event: 'verdict', result: 'healed\nreally' },
    { time: '2026-12-22T22:00:01.000Z', noteId: null, role: null, event: 'stop', result: null },
  ]);
});

test('beats every 5 minutes until stopped', () => {
  const log = NightLog.start(runsDir);
  mock.timers.tick(5 * MINUTE - 1);
  assert.deepEqual(eventsOf(log), ['start']);
  mock.timers.tick(1);
  assert.deepEqual(eventsOf(log), ['start', 'heartbeat']);
  mock.timers.tick(5 * MINUTE);
  log.stop();
  mock.timers.tick(20 * MINUTE);
  assert.deepEqual(eventsOf(log), ['start', 'heartbeat', 'heartbeat', 'stop']);
});

test('logs a gap when the Mac slept, and starts the clock again', () => {
  const log = NightLog.start(runsDir);
  log.write({ noteId: 'n', role: 'judge', event: 'step_start' });
  // One heartbeat at a time, because a mocked tick moves the date only once.
  for (let i = 0; i < 4; i++) mock.timers.tick(5 * MINUTE);
  assert.equal(log.workingMs, 20 * MINUTE);
  mock.timers.tick(60 * MINUTE);
  const lines = linesOf(log).map((line) => JSON.parse(line));
  const gap = lines.find(({ event }) => event === 'gap');
  assert.equal(gap.result.reason, 'the Mac slept');
  assert.ok(gap.result.ms >= 60 * MINUTE);
  assert.ok(log.workingMs < 20 * MINUTE);
  log.stop();
});

test('the start line says how the run was started, and the folder can have a label', () => {
  const log = NightLog.start(runsDir, { label: 'rehearsal-', result: { rehearsal: true } });
  log.stop();
  assert.equal(relative(runsDir, log.file), join('rehearsal-2026-12-22T22-00-00.000Z', 'night.jsonl'));
  assert.deepEqual(JSON.parse(linesOf(log)[0]!).result, { rehearsal: true });
});

test('after a resume the clock starts again', () => {
  const killed = NightLog.start(runsDir);
  killed.write({ noteId: 'n', role: 'judge', event: 'step_start' });
  mock.timers.tick(4 * MINUTE);
  const log = NightLog.resume(killed.file);
  assert.equal(log.workingMs, 0);
  log.stop();
  killed.stop();
});

test('logs a wait, its reason and its length, also when the wait fails', async () => {
  const log = NightLog.start(runsDir);
  const about = { noteId: 'mui-1', role: 'prover' };
  const value = await log.wait('rate limit', async () => {
    mock.timers.tick(2 * MINUTE);
    return 'ready';
  }, about);
  assert.equal(value, 'ready');
  await assert.rejects(log.wait('no network', () => Promise.reject(new Error('gave up'))), /gave up/);
  log.stop();

  const waits = linesOf(log).slice(1, -1).map((line) => JSON.parse(line));
  assert.deepEqual(waits.map(({ noteId, role, event, result }) => ({ noteId, role, event, result })), [
    { ...about, event: 'wait', result: { reason: 'rate limit' } },
    { ...about, event: 'wait_end', result: { reason: 'rate limit', waitedMs: 2 * MINUTE } },
    { noteId: null, role: null, event: 'wait', result: { reason: 'no network' } },
    { noteId: null, role: null, event: 'wait_end', result: { reason: 'no network', waitedMs: 0 } },
  ]);
});

test('resume keeps every earlier byte and survives a half-written line', () => {
  const killed = NightLog.start(runsDir);
  appendFileSync(killed.file, '{"time":"2026-12-');
  const before = readFileSync(killed.file, 'utf8');

  const log = NightLog.resume(killed.file);
  log.stop();

  const text = readFileSync(log.file, 'utf8');
  assert.ok(text.startsWith(before));
  const lines = linesOf(log);
  assert.equal(lines.length, 4);
  assert.deepEqual([0, 2, 3].map((i) => JSON.parse(lines[i]!).event), ['start', 'resume', 'stop']);
});

test('resume needs an existing log', () => {
  assert.throws(() => NightLog.resume(join(runsDir, 'missing.jsonl')), { code: 'ENOENT' });
});

test('nothing can be written after stop', () => {
  const log = NightLog.start(runsDir);
  log.stop();
  assert.throws(() => log.write({ event: 'late' }), /stopped/);
  assert.deepEqual(eventsOf(log), ['start', 'stop']);
});

test('the heartbeat does not keep the process alive', () => {
  // Node lists only the timers that would keep it alive.
  const script = `import { NightLog } from ${JSON.stringify(new URL('../src/night-log.ts', import.meta.url).href)};
    const timers = () => process.getActiveResourcesInfo().filter((name) => name === 'Timeout').length;
    const before = timers();
    NightLog.start(${JSON.stringify(runsDir)});
    const after = timers();
    setInterval(() => {}, 1000);
    console.log(before, after, timers());
    process.exit(0);`;
  const { stdout, stderr } = spawnSync(process.execPath, ['--input-type=module', '-e', script], { encoding: 'utf8' });
  assert.equal(stdout, '0 0 1\n', stderr);
});
