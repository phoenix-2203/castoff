import { mkdtemp, readFile, realpath, rm } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';
import { createOmega } from '@future-agi/omega-core';
import { cloneProject } from './clone.ts';
import { NOTE_MS, NOTE_WAIT_MS, WAIT_MS } from './crew.ts';
import { findFacts } from './facts.ts';
import type { Facts } from './facts.ts';
import { diskProblem, freeDisk, freshWorkDir, takeLock } from './night.ts';
import { TirionModelProvider } from './reader.ts';
import { REVIEW_RESULTS, ReviewLog } from './review-log.ts';
import type { Review, ReviewResult } from './review-log.ts';
import { createReviewer, parseReview, QUESTION_NAMES, QUESTIONS, reviewerPrompt } from './reviewer.ts';
import type { Answers, ReviewSubject } from './reviewer.ts';
import { readRun } from './runs.ts';
import type { SavedRun } from './runs.ts';
import { prepareState } from './state.ts';
import { readStories } from './stories.ts';
import type { Story } from './stories.ts';
import { askTirion } from './tirion.ts';
import { NoteClocks } from './waiting.ts';
import { errorText, work } from './work.ts';
import type { WorkOptions } from './work.ts';

export interface ReviewOptions {
  /** The project folder. */
  root: string;
  /** The run, named by its folder in `runs/`. */
  run: string;
  say: (line: string) => void;
  waitMs?: number;
  /** All the waiting for one note. */
  noteWaitMs?: number;
  freeBytes?: () => number;
}

const REVIEWER_MS = 10 * 60_000;

/** Reviews the patch of every healed note of a finished run. Notes that already have a review are left alone. */
export async function reviewRun(options: ReviewOptions): Promise<void> {
  const { root, say, freeBytes = () => freeDisk(root) } = options;
  const { name } = readRun(root, options.run);
  prepareState(root);
  // The same lock as the crew's, because both clear the same work folder.
  const lock = takeLock(root);
  try {
    const run = readRun(root, name);
    if (!isFinished(run)) throw new Error(`the run ${name} is not finished`);
    const stories = readStories(run.lines).filter(({ result }) => result?.verdict === 'healed' && result.patch !== null);
    const log = new ReviewLog(run.dir);
    log.repair();
    const done = log.read();
    const workDir = freshWorkDir(root, say);
    for (const story of stories.filter(({ id }) => done?.has(id) !== true)) {
      const problem = diskProblem(freeBytes());
      if (problem !== null) throw new Error(`stopped: ${problem}. The same command goes on with the notes that are left`);
      say(`${story.id}: started`);
      log.add(await reviewNote(story, run, workDir, options));
    }
    for (const line of describeReviews([...(log.read()?.values() ?? [])])) say(line);
  } finally {
    lock.release();
  }
}

/** The last process that worked on it came to its own end. */
function isFinished({ lines }: SavedRun): boolean {
  return lines.findLast(({ event }) => ['start', 'resume', 'stop'].includes(event))?.event === 'stop';
}

async function reviewNote(story: Story, run: SavedRun, workDir: string, options: ReviewOptions): Promise<Review> {
  const { say, waitMs = WAIT_MS, noteWaitMs = NOTE_WAIT_MS } = options;
  const clocks = new NoteClocks({ workMs: NOTE_MS, waitMs: noteWaitMs });
  const { signal } = clocks;
  const log = sayWaits(say);
  const step = <T>(role: string, action: () => Promise<T>): Promise<T> =>
    work({ log, about: { noteId: story.id, role }, waitMs, signal, onWait: (waits) => clocks.waits(waits) }, async () => ({
      output: await action(),
      summary: null,
    }));

  const temp = await mkdtemp(join(workDir, 'review-'));
  let commit: string | null = null;
  let facts: Facts | null = null;
  const finish = (result: ReviewResult, reasons: string[], answers: Answers | null): Review => ({
    ...{ time: new Date().toISOString(), noteId: story.id, result, reasons, commit, facts, answers },
  });
  try {
    const subject = await readSubject(story, run);
    const project = await step('clone', () => cloneProject({ repo: story.repo, commit: story.commit, temp }, signal));
    commit = project.commit;
    const { path, packageName, patch } = subject;
    const found = await step('facts', () => findFacts({ project, path, patch, packageName, fixedAt: story.fixedAt, temp }, signal));
    facts = found;
    const prompt = await reviewerPrompt(subject, found, project);
    const answer = await askReviewer(prompt, signal, (text, stop) =>
      step('reviewer', () => askTirion(text, { workDir, timeoutMs: REVIEWER_MS, signal: stop ?? signal })),
    );
    const answers = await parseReview(answer, subject, project);
    const reasons = findReasons(found, answers);
    return finish(reasons.length === 0 ? 'ready_to_propose' : 'needs_a_person', reasons, answers);
  } catch (error) {
    return finish('could_not_review', [errorText(signal.aborted ? signal.reason : error)], null);
  } finally {
    clocks.stop();
    await rm(temp, { recursive: true, force: true, maxRetries: 5 });
  }
}

/** Everything that is known about the note without its project. */
async function readSubject(story: Story, run: SavedRun): Promise<ReviewSubject> {
  const dir = join(run.dir, 'probes', story.id);
  const readOwn = async (name: string) => {
    const file = await realpath(join(dir, name));
    if (!file.startsWith(run.dir + sep)) throw new Error(`${relative(run.dir, join(dir, name))} leads out of the folder of the run`);
    return readFile(file, 'utf8');
  };
  const { repo, path, url, versions, said } = story;
  const packageName = versions?.packageName ?? null;
  return {
    ...{ repo, path, url, packageName, said },
    versions: versions?.versions ?? null,
    currentFrom: packageName === null ? null : (versions?.currentFrom[packageName] ?? null),
    patch: await readOwn('removal.patch'),
    probe: await readOwn('probe.mjs'),
  };
}

async function askReviewer(
  prompt: string,
  signal: AbortSignal,
  ask: ConstructorParameters<typeof TirionModelProvider>[0],
): Promise<string> {
  const app = createOmega({ providers: [new TirionModelProvider(ask)], agents: [createReviewer()], autoTracing: false, modelRetry: false });
  const { content } = await app.run(prompt, { signal });
  return typeof content === 'string' ? content : JSON.stringify(content);
}

/** The night log stays as it is, so waits are only told on the screen. */
function sayWaits(say: (line: string) => void): WorkOptions['log'] {
  return {
    write: ({ event, noteId, result }) => {
      if (event === 'held_up') say(`${noteId}: ${oneLine(String(result)).slice(0, 300)}`);
    },
    wait: async (reason, until, about) => {
      say(`${about?.noteId}: waiting (${reason})`);
      return until();
    },
  };
}

/** Code decides, not the model. It is ready only when there is nothing in this list. */
export function findReasons({ patchProblem, changesCode, commit }: Pick<Facts, 'patchProblem' | 'changesCode' | 'commit'>, answers: Answers): string[] {
  const reasons: string[] = [];
  if (patchProblem !== null) reasons.push(`The patch does not apply to commit ${commit.slice(0, 7)}: ${patchProblem}`);
  else if (changesCode === false) reasons.push('The patch changes only comments');
  else if (changesCode === null) reasons.push('It could not be worked out whether the patch changes code');
  for (const name of QUESTION_NAMES) {
    const { answer, because, file, line } = answers[name];
    if (answer !== 'no') reasons.push(`${QUESTIONS[name]} ${answer === 'yes' ? 'Yes' : 'Cannot tell'}: ${because} (${file}:${line})`);
  }
  return reasons;
}

function describeReviews(reviews: readonly Review[]): string[] {
  return [
    ...REVIEW_RESULTS.map((result) => `${result}: ${reviews.filter((review) => review.result === result).length}`),
    ...reviews.map(({ noteId, result, reasons }) => `${noteId}: ${result}${reasons.length === 0 ? '' : ` (${oneLine(reasons.join('; '))})`}`),
  ];
}

function oneLine(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}
