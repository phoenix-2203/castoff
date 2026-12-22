import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { Clock, describeClock, HOUR, parseLog, readClock, showDuration } from '../src/clock.ts';
import { madeUpNight } from './made-up-night.ts';

const hours = (ms: number) => ms / HOUR;
const minutes = (ms: number) => ms / 60_000;

describe('made-up nights', () => {
  test('a clean night passes', () => {
    const report = readClock(madeUpNight([{ work: 200 }, { idle: 1 }, { work: 220 }]));
    assert.equal(report.pass, true);
    assert.equal(hours(report.workingMs), 7);
    assert.deepEqual([report.waitingMs, report.gaps.length, report.restarts], [0, 0, 0]);
    assert.equal(minutes(report.longest.to - report.longest.from), 421);
  });

  test('a long wait pauses the clock, and does not start it again', () => {
    const report = readClock(madeUpNight([{ work: 240 }, { waitFirst: 180, work: 180 }]));
    assert.equal(report.pass, true);
    assert.deepEqual([hours(report.workingMs), hours(report.waitingMs)], [7, 3]);
    assert.equal(report.stretches.length, 1);
  });

  test('waiting never makes up for work', () => {
    const report = readClock(madeUpNight([{ work: 180 }, { waitFirst: 300, work: 60 }]));
    assert.equal(hours(report.longest.to - report.longest.from), 9);
    assert.equal(hours(report.bestWorkingMs), 4);
    assert.equal(report.pass, false);
  });

  test('a restart at hour 5 starts the clock again', () => {
    const report = readClock(madeUpNight([{ work: 300 }, { restartAfter: 1 }, { work: 300 }]));
    assert.equal(report.pass, false);
    assert.deepEqual([hours(report.workingMs), hours(report.bestWorkingMs)], [10, 5]);
    assert.deepEqual([report.restarts, report.gaps.length], [1, 0]);
  });

  test('six hours after a restart pass', () => {
    assert.equal(readClock(madeUpNight([{ work: 300 }, { restartAfter: 1 }, { work: 360 }])).pass, true);
  });

  test('a sleeping Mac is a gap that counts for nothing', () => {
    const report = readClock(madeUpNight([{ work: 180 }, { sleep: 40 }, { work: 300 }]));
    assert.equal(report.pass, false);
    assert.deepEqual(report.gaps.map(({ from, to }) => minutes(to - from)), [40]);
    assert.deepEqual([hours(report.workingMs), hours(report.bestWorkingMs)], [8, 5]);
  });

  test('a Mac that slept in the middle of a note counts none of that time', () => {
    const night = madeUpNight([{ work: 400 }]);
    const asleep = night.filter(({ event, time }) => {
      return event !== 'heartbeat' || time < '2026-12-22T23:01' || time > '2026-12-22T23:20';
    });
    const report = readClock(asleep);
    assert.deepEqual([report.gaps.length, report.pass], [1, false]);
    assert.equal(minutes(report.workingMs), 400 - 20);
  });

  test('just under 6 hours fails, and 6 hours pass', () => {
    const almost = readClock(madeUpNight([{ work: 359.99 }]));
    assert.equal(almost.pass, false);
    assert.match(describeClock(almost).at(-1)!, /^FAIL: .* is 5 h 59 min, 6 h are needed$/);
    assert.equal(readClock(madeUpNight([{ work: 360 }])).pass, true);
  });
});

describe('the edges', () => {
  test('up to 10 minutes between heartbeats is no gap', () => {
    assert.equal(readClock(madeUpNight([{ work: 180 }, { sleep: 10 }, { work: 180 }])).pass, true);
    assert.equal(readClock(madeUpNight([{ work: 180 }, { sleep: 10.1 }, { work: 180 }])).pass, false);
  });

  test('idle time is neither work nor waiting', () => {
    const report = readClock(madeUpNight([{ work: 60 }, { idle: 30 }]));
    assert.deepEqual([minutes(report.workingMs), report.waitingMs], [60, 0]);
  });

  test('other work that goes on during a wait counts as work', () => {
    const line = (minute: number, event: string, role: string | null = null) => ({
      time: new Date(minute * 60_000).toISOString(),
      noteId: null,
      role,
      event,
      result: null,
    });
    const report = readClock([
      line(0, 'start'),
      line(0, 'step_start', 'reader'),
      line(1, 'wait', 'reader'),
      line(2, 'step_start', 'scout'),
      line(5, 'step_done', 'scout'),
      line(7, 'wait_end', 'reader'),
      line(8, 'step_done', 'reader'),
      line(9, 'stop'),
    ]);
    assert.deepEqual([minutes(report.workingMs), minutes(report.waitingMs)], [5, 3]);
  });

  test('a night that was killed is read up to its last whole line', () => {
    const lines = madeUpNight([{ work: 30 }], { stops: false });
    const text = `${lines.map((line) => JSON.stringify(line)).join('\n')}\n{"time":"2026-`;
    assert.equal(minutes(readClock(parseLog(text)).workingMs), 30);
    assert.throws(() => readClock(parseLog('')), /the night log is empty/);
  });

  test('a live run sees the working time of the stretch that is going on', () => {
    const clock = new Clock();
    const [start, step] = madeUpNight([{ work: 3 }]);
    clock.add(start!);
    clock.add(step!);
    const from = Date.parse(start!.time);
    assert.equal(minutes(clock.currentWorkingMs(from + 4 * 60_000)), 4);
    assert.equal(clock.currentWorkingMs(from + 11 * 60_000), 0);
  });
});

test('describeClock prints every number', () => {
  const night = madeUpNight([{ work: 180 }, { sleep: 40 }, { waitFirst: 30, work: 60 }, { restartAfter: 2 }, { work: 5 }]);
  assert.deepEqual(describeClock(readClock(night)), [
    'start: 2026-12-22 21:00:00 UTC',
    'end: 2026-12-23 02:17:00 UTC',
    'longest unbroken stretch: 3 h 0 min, with 3 h 0 min of working time',
    'working time: 4 h 5 min',
    'waiting time: 30 min',
    'gaps: 1, 40 min from 2026-12-23 00:00:00 UTC',
    'restarts: 1',
    'FAIL: the most working time in one stretch without a restart or gap is 3 h 0 min, 6 h are needed',
  ]);
  assert.equal(showDuration(59_999), '59 s');
});
