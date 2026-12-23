const LIMIT = /usage limit|rate[ _-]?limit|too many requests|\b(?:HTTP|status|error|code)[ :]*429\b|\bE429\b|quota exceeded/i;
const NETWORK =
  /\b(?:ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ECONNRESET|ETIMEDOUT|ENETUNREACH|EHOSTUNREACH|ENETDOWN)\b|network is unreachable|could not resolve host|no such host|error connecting to|check your internet connection|failed to connect to|connection (?:timed out|reset by peer)/i;
/** As in rate-limit, express-rate-limit or @upstash/ratelimit, all in one word. */
const PACKAGE_WORD = /rate[-_]?limit/i;
/** Git says "The requested URL returned error: 503". */
const SERVER = /\bHTTP 50[0234]\b|\bE50[0234]\b|returned error: 50[0234]\b/;

/** A failure that passes by itself. The step is tried again after a wait, and the note does not fail. */
export class WaitError extends Error {
  readonly reason: string;
  /** How long to wait, when that is known. */
  readonly waitMs: number | undefined;

  constructor(reason: string, detail: string, waitMs?: number) {
    super(`${reason}: ${detail}`);
    this.name = 'WaitError';
    this.reason = reason;
    this.waitMs = waitMs;
  }
}

/** The error for a failed command: a WaitError when its message says that waiting helps. */
export function commandError(what: string, message: string): Error {
  return errorFor(what, message.trim(), LIMIT.test(message));
}

/**
 * The same for npm, whose output can name packages such as express-rate-limit. When it gives an error code, only that
 * code says whether it was a limit. Without one, words that can be a package name do not count.
 */
export function npmError(what: string, output: string): Error {
  const code = /^npm (?:error|ERR!) code (\S+)/m.exec(output)?.[1];
  const isLimit = code === undefined ? LIMIT.test(output.replace(/\S+/g, (word) => (PACKAGE_WORD.test(word) ? '' : word))) : code === 'E429';
  return errorFor(what, output.trim(), isLimit);
}

function errorFor(what: string, text: string, isLimit: boolean): Error {
  if (isLimit) return new WaitError('usage or rate limit', `${what}: ${text}`);
  if (NETWORK.test(text)) return new WaitError('no network', `${what}: ${text}`);
  if (SERVER.test(text)) return new WaitError('the service is down', `${what}: ${text}`, 60_000);
  return new Error(`${what}: ${text}`);
}

/**
 * Counts the time between start and stop, and aborts when that is used up. A note has one for its working time and one
 * for its waiting time, so that neither uses up the other.
 */
export class NoteClock {
  readonly #controller = new AbortController();
  readonly #kind: 'working' | 'waiting';
  #leftMs: number;
  #startedAt = 0;
  #timer: NodeJS.Timeout | undefined;

  constructor(limitMs: number, kind: 'working' | 'waiting' = 'working') {
    this.#leftMs = limitMs;
    this.#kind = kind;
  }

  /** Aborts when the time is used up. */
  get signal(): AbortSignal {
    return this.#controller.signal;
  }

  start(): void {
    if (this.#timer !== undefined) return;
    this.#startedAt = Date.now();
    this.#timer = setTimeout(
      () => this.#controller.abort(new Error(`the note used up its ${this.#kind} time`)),
      this.#leftMs,
    );
  }

  stop(): void {
    if (this.#timer === undefined) return;
    clearTimeout(this.#timer);
    this.#timer = undefined;
    this.#leftMs = Math.max(0, this.#leftMs - (Date.now() - this.#startedAt));
  }
}

/** The working and the waiting time of one note. Exactly one of the two runs, from the start until `stop`. */
export class NoteClocks {
  readonly #working: NoteClock;
  readonly #waiting: NoteClock;
  /** Aborts when either time is used up, or with the signal from outside. */
  readonly signal: AbortSignal;

  constructor({ workMs, waitMs, signal }: { workMs: number; waitMs: number; signal?: AbortSignal | undefined }) {
    this.#working = new NoteClock(workMs);
    this.#waiting = new NoteClock(waitMs, 'waiting');
    this.signal = AbortSignal.any([this.#working.signal, this.#waiting.signal, ...(signal === undefined ? [] : [signal])]);
    this.#working.start();
  }

  /** Changes over when the note starts to wait, and when it goes on. */
  waits(waits: boolean): void {
    const [running, next] = waits ? [this.#working, this.#waiting] : [this.#waiting, this.#working];
    running.stop();
    next.start();
  }

  stop(): void {
    this.#working.stop();
    this.#waiting.stop();
  }
}
