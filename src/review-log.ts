import { closeSync, existsSync, fsyncSync, openSync, readFileSync, realpathSync, truncateSync, writeSync } from 'node:fs';
import { join } from 'node:path';
import type { Facts } from './facts.ts';
import type { Answers } from './reviewer.ts';

/** In the order they are counted and shown. */
export const REVIEW_RESULTS = ['ready_to_propose', 'needs_a_person', 'could_not_review'] as const;
export type ReviewResult = (typeof REVIEW_RESULTS)[number];

/** One line of `review.jsonl`. */
export interface Review {
  time: string;
  noteId: string;
  result: ReviewResult;
  /** Empty only when it is ready. */
  reasons: string[];
  /** The commit that was looked at. Null when there was no clone. */
  commit: string | null;
  facts: Facts | null;
  answers: Answers | null;
}

/** The reviews of one run, in a file of its own beside the night log. */
export class ReviewLog {
  readonly #file: string;

  /** `runDir` is the real path of the run's folder. */
  constructor(runDir: string) {
    this.#file = join(runDir, 'review.jsonl');
    if (existsSync(this.#file) && realpathSync(this.#file) !== this.#file) throw new Error(`${this.#file} must not be a link`);
  }

  /** Null when nothing was ever reviewed. A line that a kill cut in half does not count. */
  read(): Map<string, Review> | null {
    if (!existsSync(this.#file)) return null;
    const whole = readFileSync(this.#file, 'utf8').split('\n').slice(0, -1);
    return new Map(whole.map((line) => JSON.parse(line) as Review).map((review) => [review.noteId, review]));
  }

  /** Takes away the half line that a kill can leave, so that every line is a whole review. */
  repair(): void {
    if (!existsSync(this.#file)) return;
    const bytes = readFileSync(this.#file);
    const end = bytes.lastIndexOf('\n') + 1;
    if (end < bytes.length) truncateSync(this.#file, end);
  }

  /** Writes one line, and returns only when it is on the disk. */
  add(review: Review): void {
    const file = openSync(this.#file, 'a');
    try {
      writeSync(file, `${JSON.stringify(review)}\n`);
      fsyncSync(file);
    } finally {
      closeSync(file);
    }
  }
}
