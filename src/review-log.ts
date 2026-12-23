import { closeSync, existsSync, fsyncSync, openSync, readFileSync, realpathSync, truncateSync, writeSync } from 'node:fs';
import { join } from 'node:path';
import type { Facts } from './facts.ts';
import { QUESTION_NAMES, QUESTIONS } from './reviewer.ts';
import type { Answers, Question } from './reviewer.ts';

/** In the order they are counted and shown. */
export const REVIEW_RESULTS = ['ready_to_propose', 'needs_a_person', 'could_not_review'] as const;
export type ReviewResult = (typeof REVIEW_RESULTS)[number];

/** One line of `review.jsonl`. */
export interface Review extends Outcome {
  time: string;
  noteId: string;
  /** The commit that was looked at. Null when there was no clone. */
  commit: string | null;
  facts: Facts | null;
  answers: Answers | null;
}

export interface Outcome {
  result: ReviewResult;
  /** Empty only when it is ready. */
  reasons: string[];
}

/** A saved review, with its result worked out again by the rule of today. */
export interface ReadReview extends Review {
  /** What the Reviewer said about uses that the probe did not test. Null when it found none. */
  worthChecking: string | null;
}

/** A probe is small on purpose, so nearly every project does more than it tests. Alone that is no reason to stop a patch. */
const ONLY_WORTH_CHECKING: Question = 'usedInAnotherWay';

/** Code decides, not the model. It is ready only when there is no reason against it. */
export function decideReview({ patchProblem, changesCode, commit }: Pick<Facts, 'patchProblem' | 'changesCode' | 'commit'>, answers: Answers): Outcome {
  const reasons: string[] = [];
  if (patchProblem !== null) reasons.push(`The patch does not apply to commit ${commit.slice(0, 7)}: ${patchProblem}`);
  else if (changesCode === false) reasons.push('The patch changes only comments');
  else if (changesCode === null) reasons.push('It could not be worked out whether the patch changes code');
  for (const name of QUESTION_NAMES) {
    const objection = name === ONLY_WORTH_CHECKING ? null : describeAnswer(name, answers);
    if (objection !== null) reasons.push(objection);
  }
  return { result: reasons.length === 0 ? 'ready_to_propose' : 'needs_a_person', reasons };
}

/** The question with its answer. Null when that is no. */
function describeAnswer(name: Question, answers: Answers): string | null {
  const { answer, because, file, line } = answers[name];
  return answer === 'no' ? null : `${QUESTIONS[name]} ${answer === 'yes' ? 'Yes' : 'Cannot tell'}: ${because} (${file}:${line})`;
}

/** The result in the file is the one of the day it was written. It only counts when there is nothing to work it out from. */
function readAgain(review: Review): ReadReview {
  const { facts, answers } = review;
  if (facts === null || answers === null) return { ...review, worthChecking: null };
  return { ...review, ...decideReview(facts, answers), worthChecking: describeAnswer(ONLY_WORTH_CHECKING, answers) };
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
  read(): Map<string, ReadReview> | null {
    if (!existsSync(this.#file)) return null;
    const whole = readFileSync(this.#file, 'utf8').split('\n').slice(0, -1);
    const reviews = whole.map((line) => readAgain(JSON.parse(line) as Review));
    return new Map(reviews.map((review) => [review.noteId, review]));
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
