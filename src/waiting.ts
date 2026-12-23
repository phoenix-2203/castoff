const LIMIT = /usage limit|rate[ _-]?limit|too many requests|\b(?:HTTP|status|error|code)[ :]*429\b|\bE429\b|quota exceeded/i;
const NETWORK =
  /\b(?:ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ECONNRESET|ETIMEDOUT|ENETUNREACH|EHOSTUNREACH|ENETDOWN)\b|network is unreachable|could not resolve host|no such host|error connecting to|check your internet connection/i;
/** As in rate-limit, express-rate-limit or @upstash/ratelimit, all in one word. */
const PACKAGE_WORD = /rate[-_]?limit/i;
const SERVER = /\bHTTP 50[0234]\b|\bE50[0234]\b/;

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
