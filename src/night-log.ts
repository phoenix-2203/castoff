import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Clock, MAX_BEAT_GAP_MS, parseLog } from './clock.ts';

export interface NightEvent {
  event: string;
  noteId?: string;
  role?: string;
  /** Any JSON value. */
  result?: unknown;
}

const HEARTBEAT_MS = 5 * 60_000;

/** Append-only log of one night: one JSON line per event, written at once so `kill -9` loses nothing. */
export class NightLog {
  readonly file: string;
  /** The strict clock, fed with every line of this log. */
  readonly clock = new Clock();
  #heartbeat: NodeJS.Timeout;
  #lastBeat = Date.now();
  #stopped = false;

  /**
   * Creates `<runsDir>/<label><start time>/night.jsonl`. Colons in the time become dashes, for Windows.
   * `result` goes in the start line, so that the log alone says how the run was started.
   */
  static start(runsDir: string, { label = '', result }: { label?: string; result?: unknown } = {}): NightLog {
    const dir = join(runsDir, label + new Date().toISOString().replaceAll(':', '-'));
    mkdirSync(dir, { recursive: true });
    const file = join(dir, 'night.jsonl');
    writeFileSync(file, '', { flag: 'wx' });
    return new NightLog(file, { event: 'start', result });
  }

  /** Continues the log of a run that was killed. */
  static resume(file: string): NightLog {
    const text = readFileSync(file, 'utf8');
    // A kill in the middle of a write leaves half a line. End it, so the next event gets its own.
    if (text !== '' && !text.endsWith('\n')) appendFileSync(file, '\n');
    return new NightLog(file, { event: 'resume' }, text);
  }

  private constructor(file: string, first: NightEvent, earlier = '') {
    this.file = file;
    for (const line of parseLog(earlier)) this.clock.add(line);
    this.write(first);
    this.#heartbeat = setInterval(() => this.#beat(), HEARTBEAT_MS);
    this.#heartbeat.unref();
  }

  /** Working time in this process since the last gap. */
  get workingMs(): number {
    return this.clock.currentWorkingMs(Date.now());
  }

  write({ event, noteId, role, result }: NightEvent): void {
    if (this.#stopped) throw new Error(`the night log is stopped, cannot write "${event}"`);
    const line = {
      time: new Date().toISOString(),
      noteId: noteId ?? null,
      role: role ?? null,
      event,
      result: result ?? null,
    };
    appendFileSync(this.file, `${JSON.stringify(line)}\n`);
    this.clock.add(line);
  }

  /** Logs the wait and its reason, then how long it took, so waiting can be told apart from working. */
  async wait<T>(reason: string, until: () => Promise<T>, about: { noteId?: string; role?: string } = {}): Promise<T> {
    this.write({ ...about, event: 'wait', result: { reason } });
    const startedAt = Date.now();
    try {
      return await until();
    } finally {
      this.write({ ...about, event: 'wait_end', result: { reason, waitedMs: Date.now() - startedAt } });
    }
  }

  stop(result?: unknown): void {
    this.write({ event: 'stop', result });
    this.#stopped = true;
    clearInterval(this.#heartbeat);
  }

  #beat(): void {
    const now = Date.now();
    if (now - this.#lastBeat > MAX_BEAT_GAP_MS) {
      const result = { from: new Date(this.#lastBeat).toISOString(), ms: now - this.#lastBeat, reason: 'the Mac slept' };
      this.write({ event: 'gap', result });
    }
    this.#lastBeat = now;
    this.write({ event: 'heartbeat' });
  }
}
