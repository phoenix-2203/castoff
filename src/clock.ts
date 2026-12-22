/** One line of a night log. */
export interface LogLine {
  time: string;
  noteId: string | null;
  role: string | null;
  event: string;
  result: unknown;
}

export interface Span {
  from: number;
  to: number;
}

/** Time in one process without a restart or a gap. */
export interface Stretch extends Span {
  workingMs: number;
  waitingMs: number;
}

export interface ClockReport extends Span {
  stretches: Stretch[];
  /** The stretch that took longest from start to end. */
  longest: Stretch;
  /** The most working time in one stretch, which is what decides. */
  bestWorkingMs: number;
  workingMs: number;
  waitingMs: number;
  /** Times the Mac slept. Nothing in them counts. */
  gaps: Span[];
  restarts: number;
  pass: boolean;
}

const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;
export const MAX_BEAT_GAP_MS = 10 * MINUTE;
const NEEDED_MS = 6 * HOUR;

/** Events that prove the process was awake at that time. */
const BEATS = new Set(['start', 'resume', 'heartbeat', 'stop']);

/**
 * The strict clock of SPEC.md, fed with a night log line by line. A live run and `castoff clock` both use it.
 * It works out working and waiting time from the events alone, and never trusts a number in the log.
 */
export class Clock {
  /** Everything in progress, by note and role. True while it only waits. */
  readonly #open = new Map<string, { waits: boolean; hasStep: boolean }>();
  readonly #stretches: Stretch[] = [];
  readonly #gaps: Span[] = [];
  #restarts = 0;
  #last = 0;
  #lastBeat = 0;
  /** Since the last beat. Dropped when the next beat comes too late. */
  #working = 0;
  #waiting = 0;

  add(line: LogLine): void {
    const time = Date.parse(line.time);
    if (Number.isNaN(time)) return;
    if (this.#stretches.length === 0) this.#begin(time);
    else if (line.event === 'resume') this.#restart(time);
    else this.#pass(time);
    if (BEATS.has(line.event)) this.#beat(time);
    this.#track(line);
  }

  /** Working time of the stretch that is going on, up to now. */
  currentWorkingMs(now: number): number {
    const since = now - this.#last;
    if (now - this.#lastBeat > MAX_BEAT_GAP_MS) return 0;
    return (this.#stretches.at(-1)?.workingMs ?? 0) + this.#working + (this.#state() === 'working' ? Math.max(0, since) : 0);
  }

  report(): ClockReport | null {
    const current = this.#stretches.at(-1);
    if (current === undefined) return null;
    // What came after the last beat counts, unless that already took too long.
    const isLate = this.#last - this.#lastBeat > MAX_BEAT_GAP_MS;
    const last: Stretch = isLate
      ? { ...current, to: this.#lastBeat }
      : { ...current, to: this.#last, workingMs: current.workingMs + this.#working, waitingMs: current.waitingMs + this.#waiting };
    const stretches = [...this.#stretches.slice(0, -1), last];
    const gaps = isLate ? [...this.#gaps, { from: this.#lastBeat, to: this.#last }] : [...this.#gaps];
    const sum = (pick: (stretch: Stretch) => number) => stretches.reduce((total, stretch) => total + pick(stretch), 0);
    const bestWorkingMs = Math.max(...stretches.map(({ workingMs }) => workingMs));
    return {
      from: stretches[0]!.from,
      to: this.#last,
      stretches,
      longest: stretches.reduce((best, stretch) => (stretch.to - stretch.from > best.to - best.from ? stretch : best), stretches[0]!),
      bestWorkingMs,
      workingMs: sum(({ workingMs }) => workingMs),
      waitingMs: sum(({ waitingMs }) => waitingMs),
      gaps,
      restarts: this.#restarts,
      pass: bestWorkingMs >= NEEDED_MS,
    };
  }

  #begin(time: number): void {
    this.#stretches.push({ from: time, to: time, workingMs: 0, waitingMs: 0 });
    this.#last = time;
    this.#lastBeat = time;
    this.#working = 0;
    this.#waiting = 0;
  }

  /** The old process died some time after its last line. Nothing it had in progress goes on. */
  #restart(time: number): void {
    this.#closeStretch(this.#last);
    this.#open.clear();
    this.#restarts++;
    this.#begin(time);
  }

  #closeStretch(end: number): void {
    const current = this.#stretches.at(-1)!;
    if (end - this.#lastBeat > MAX_BEAT_GAP_MS) {
      this.#gaps.push({ from: this.#lastBeat, to: end });
      current.to = this.#lastBeat;
      return;
    }
    current.to = end;
    current.workingMs += this.#working;
    current.waitingMs += this.#waiting;
  }

  /** Counts the time since the last line for what was going on then. */
  #pass(time: number): void {
    const passed = Math.max(0, time - this.#last);
    const state = this.#state();
    if (state === 'working') this.#working += passed;
    if (state === 'waiting') this.#waiting += passed;
    this.#last = Math.max(this.#last, time);
  }

  #beat(time: number): void {
    this.#closeStretch(time);
    if (time - this.#lastBeat > MAX_BEAT_GAP_MS) {
      this.#begin(time);
      return;
    }
    this.#lastBeat = Math.max(this.#lastBeat, time);
    this.#working = 0;
    this.#waiting = 0;
  }

  #state(): 'working' | 'waiting' | 'idle' {
    const open = [...this.#open.values()];
    if (open.some(({ waits }) => !waits)) return 'working';
    return open.length > 0 ? 'waiting' : 'idle';
  }

  #track({ event, noteId, role }: LogLine): void {
    const key = JSON.stringify([noteId, role]);
    const open = this.#open.get(key);
    if (event === 'step_start') this.#open.set(key, { waits: false, hasStep: true });
    else if (event === 'step_done' || event === 'step_failed') this.#open.delete(key);
    else if (event === 'wait') this.#open.set(key, { waits: true, hasStep: open?.hasStep ?? false });
    else if (event === 'wait_end' && open?.hasStep === true) open.waits = false;
    else if (event === 'wait_end') this.#open.delete(key);
  }
}

/** Reads a night log. A line that a kill cut in half is left out. */
export function parseLog(text: string): LogLine[] {
  return text.split('\n').flatMap((line) => {
    if (line.trim() === '') return [];
    try {
      return [JSON.parse(line) as LogLine];
    } catch {
      return [];
    }
  });
}

export function readClock(lines: readonly LogLine[]): ClockReport {
  const clock = new Clock();
  for (const line of lines) clock.add(line);
  const report = clock.report();
  if (report === null) throw new Error('the night log is empty');
  return report;
}

export function describeClock(report: ClockReport): string[] {
  const { longest, gaps, restarts, pass } = report;
  return [
    `start: ${showTime(report.from)}`,
    `end: ${showTime(report.to)}`,
    `longest unbroken stretch: ${showDuration(longest.to - longest.from)}, with ${showDuration(longest.workingMs)} of working time`,
    `working time: ${showDuration(report.workingMs)}`,
    `waiting time: ${showDuration(report.waitingMs)}`,
    `gaps: ${gaps.length}${gaps.map(({ from, to }) => `, ${showDuration(to - from)} from ${showTime(from)}`).join('')}`,
    `restarts: ${restarts}`,
    `${pass ? 'PASS' : 'FAIL'}: the most working time in one stretch without a restart or gap is ${showDuration(report.bestWorkingMs)}, 6 h are needed`,
  ];
}

export function showTime(time: number): string {
  return `${new Date(time).toISOString().slice(0, 19).replace('T', ' ')} UTC`;
}

/** Always rounded down, so that 5 h 59 min 59 s never reads as 6 h. */
export function showDuration(ms: number): string {
  const minutes = Math.floor(ms / MINUTE);
  if (minutes < 1) return `${Math.floor(ms / 1000)} s`;
  return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}
