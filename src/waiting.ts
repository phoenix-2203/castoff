const LIMIT = /usage limit|rate[ _-]?limit|too many requests|\b(?:HTTP|status|error|code)[ :]*429\b|\bE429\b|quota exceeded/i;
const NETWORK =
  /\b(?:ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ECONNRESET|ETIMEDOUT|ENETUNREACH|EHOSTUNREACH|ENETDOWN)\b|network is unreachable|could not resolve host|no such host|error connecting to|check your internet connection/i;

/** A failure that passes by itself. The step is tried again after a wait, and the note does not fail. */
export class WaitError extends Error {
  readonly reason: string;

  constructor(reason: string, detail: string) {
    super(`${reason}: ${detail}`);
    this.name = 'WaitError';
    this.reason = reason;
  }
}

/** The error for a failed command: a WaitError when its message says that waiting helps. */
export function commandError(what: string, message: string): Error {
  const text = message.trim();
  if (LIMIT.test(text)) return new WaitError('usage or rate limit', `${what}: ${text}`);
  if (NETWORK.test(text)) return new WaitError('no network', `${what}: ${text}`);
  return new Error(`${what}: ${text}`);
}

/** Counts only working time, so that waiting for a limit or the network never uses up a note's time. */
export class NoteClock {
  readonly #controller = new AbortController();
  #leftMs: number;
  #startedAt = 0;
  #timer: NodeJS.Timeout | undefined;

  constructor(limitMs: number) {
    this.#leftMs = limitMs;
    this.start();
  }

  /** Aborts when the working time is used up. */
  get signal(): AbortSignal {
    return this.#controller.signal;
  }

  start(): void {
    if (this.#timer !== undefined) return;
    this.#startedAt = Date.now();
    this.#timer = setTimeout(
      () => this.#controller.abort(new Error('the note used up its working time')),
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
