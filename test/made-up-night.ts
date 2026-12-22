import type { LogLine } from '../src/clock.ts';

const START = Date.parse('2026-12-22T21:00:00.000Z');

type Part =
  | { work: number; waitFirst?: number }
  | { sleep: number }
  /** A kill, and this many minutes until the next process starts. */
  | { restartAfter: number }
  | { idle: number };

/** Writes the log of a night from its parts, in minutes. Heartbeats come every 5 minutes while the Mac is awake. */
export function madeUpNight(parts: readonly Part[], { stops = true } = {}): LogLine[] {
  const lines: LogLine[] = [];
  let now = 0;
  let nextBeat = 5;
  const add = (event: string, extra: Partial<LogLine> = {}) =>
    lines.push({ time: new Date(START + now * 60_000).toISOString(), noteId: null, role: null, event, result: null, ...extra });
  const awake = (minutes: number) => {
    const end = now + minutes;
    while (nextBeat <= end) {
      now = nextBeat;
      add('heartbeat');
      nextBeat += 5;
    }
    now = end;
  };

  add('start');
  for (const [i, part] of parts.entries()) {
    const step = { noteId: `note-${i}`, role: 'judge' };
    if ('work' in part) {
      add('step_start', step);
      if (part.waitFirst !== undefined) {
        add('wait', { ...step, result: { reason: 'usage or rate limit' } });
        awake(part.waitFirst);
        add('wait_end', { ...step, result: { reason: 'usage or rate limit' } });
      }
      awake(part.work);
      add('step_done', step);
    } else if ('sleep' in part) {
      // The timer runs out as soon as the Mac wakes up.
      now += part.sleep;
      add('heartbeat');
      nextBeat = now + 5;
    } else if ('restartAfter' in part) {
      now += part.restartAfter;
      add('resume');
      nextBeat = now + 5;
    } else {
      awake(part.idle);
    }
  }
  if (stops) add('stop');
  return lines;
}
