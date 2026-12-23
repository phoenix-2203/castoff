import { LineFile } from './line-file.ts';
import type { ReadReview } from './review-log.ts';
import type { TryReport, TryResult } from './try-report.ts';

/** One line of `tries.jsonl`. */
export interface Try {
  time: string;
  noteId: string;
  result: TryResult;
  /** Empty only when it passed. */
  reasons: string[];
  /** The page of the job on GitHub. Null when none was started. */
  job: string | null;
  /** The commit of the project. */
  commit: string | null;
  /** The commit of our own repo that the patch was read at. */
  ours: string | null;
  report: TryReport | null;
}

/** A patch is only ready when the Reviewer says so and the try did not fail. Without a try it can still be ready. */
export function applyTries(reviews: ReadonlyMap<string, ReadReview>, tries: ReadonlyMap<string, Try> | null): Map<string, ReadReview> {
  const reason = 'The patch was tried in the project, and something new went wrong';
  return new Map(
    [...reviews].map(([id, review]) => {
      const isStopped = review.result === 'ready_to_propose' && tries?.get(id)?.result === 'failed';
      return [id, isStopped ? { ...review, result: 'needs_a_person', reasons: [reason] } : review];
    }),
  );
}

/** The tries of one run, in a file of its own beside the night log. */
export class TryLog {
  readonly #lines: LineFile<Try>;

  /** `runDir` is the real path of the run's folder. */
  constructor(runDir: string) {
    this.#lines = new LineFile(runDir, 'tries.jsonl');
  }

  /** Null when nothing was ever tried. */
  read(): Map<string, Try> | null {
    const tries = this.#lines.read();
    return tries === null ? null : new Map(tries.map((one) => [one.noteId, one]));
  }

  repair(): void {
    this.#lines.repair();
  }

  add(one: Try): void {
    this.#lines.add(one);
  }
}
