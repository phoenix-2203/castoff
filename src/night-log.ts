import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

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
  #heartbeat: NodeJS.Timeout;
  #stopped = false;

  /** Creates `<runsDir>/<start time>/night.jsonl`. Colons in the time become dashes, for Windows. */
  static start(runsDir: string): NightLog {
    const dir = join(runsDir, new Date().toISOString().replaceAll(':', '-'));
    mkdirSync(dir, { recursive: true });
    const file = join(dir, 'night.jsonl');
    writeFileSync(file, '', { flag: 'wx' });
    return new NightLog(file, 'start');
  }

  /** Continues the log of a run that was killed. */
  static resume(file: string): NightLog {
    const text = readFileSync(file, 'utf8');
    // A kill in the middle of a write leaves half a line. End it, so the next event gets its own.
    if (text !== '' && !text.endsWith('\n')) appendFileSync(file, '\n');
    return new NightLog(file, 'resume');
  }

  private constructor(file: string, firstEvent: 'start' | 'resume') {
    this.file = file;
    this.write({ event: firstEvent });
    this.#heartbeat = setInterval(() => this.write({ event: 'heartbeat' }), HEARTBEAT_MS);
    this.#heartbeat.unref();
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
}
