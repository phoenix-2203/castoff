import { readClock } from './clock.ts';
import type { ClockReport, LogLine } from './clock.ts';
import { ReviewLog } from './review-log.ts';
import type { ReadReview } from './review-log.ts';
import { isFinished, readRun } from './runs.ts';
import type { SavedRun } from './runs.ts';
import { readStories } from './stories.ts';
import type { Story } from './stories.ts';
import { applyTries, TryLog } from './try-log.ts';
import type { Try } from './try-log.ts';
import type { Verdict } from './verdict.ts';

/** What the page calls each answer, in the order it shows them. Every verdict is in exactly one of them. */
export const GROUPS = [
  { key: 'healed', label: 'can come off', verdicts: ['healed'] },
  { key: 'update', label: 'can come off after an update', verdicts: ['update_first'] },
  { key: 'broken', label: 'still broken', verdicts: ['still_broken'] },
  { key: 'unproven', label: 'not proven', verdicts: ['not_reproduced', 'could_not_tell', 'flaky', 'error'] },
  { key: 'untestable', label: 'cannot be tested', verdicts: ['cannot_test'] },
  { key: 'other', label: 'not a workaround', verdicts: ['not_a_workaround'] },
  { key: 'open', label: 'not fixed upstream', verdicts: ['not_fixed_upstream'] },
  { key: 'none', label: 'no answer', verdicts: [] },
] as const satisfies readonly { key: string; label: string; verdicts: readonly Verdict[] }[];
export type GroupKey = (typeof GROUPS)[number]['key'];

/** One note, as the last run that gave it an answer has it. */
export interface PageNote {
  story: Story;
  /** The run that has the say. */
  run: string;
  group: GroupKey;
  /** By the same rule as in the report: a failed try is in it already. */
  review: ReadReview | null;
  tried: Try | null;
  /** That run has a probe for it. */
  hasProbe: boolean;
}

/** One note of the night, with the answer it had then. */
export interface NightNote {
  story: Story;
  group: GroupKey;
  startedAt: number;
}

export interface PageData {
  /** The names of the runs. The first one is the night. */
  runs: string[];
  clock: ClockReport;
  /** In the order they were started. */
  night: NightNote[];
  /** Every note of any of the runs, once. Those of the night come first, in its order. */
  notes: PageNote[];
}

/** Reads the logs, the reviews and the tries of finished runs, and nothing else. */
export function readPageData(root: string, names: readonly string[]): PageData {
  const runs = names.map((name) => readFinishedRun(root, name));
  const [first] = runs;
  if (first === undefined) throw new Error('no run was named');
  if (new Set(runs.map(({ name }) => name)).size < runs.length) throw new Error('a run is named twice');

  const notes = new Map<string, PageNote>();
  for (const run of runs) {
    for (const note of readNotes(run)) {
      const { id, result } = note.story;
      // A later run that was stopped before it had an answer has nothing to say about the note.
      if (result !== null || !notes.has(id)) notes.set(id, note);
    }
  }
  return { runs: runs.map(({ name }) => name), clock: readClock(first.lines), night: readNight(first.lines), notes: [...notes.values()] };
}

function readFinishedRun(root: string, name: string): SavedRun {
  let run: SavedRun;
  try {
    run = readRun(root, name);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    throw new Error(`there is no run ${name} in the runs folder`);
  }
  if (!isFinished(run)) throw new Error(`the run ${run.name} is not finished`);
  return run;
}

function readNotes({ name, dir, lines }: SavedRun): PageNote[] {
  const tries = new TryLog(dir).read();
  const reviews = applyTries(new ReviewLog(dir).read() ?? new Map(), tries);
  // Both the Prover and a recheck log the path of the probe they saved.
  const saved = new Set(lines.filter(({ event }) => event === 'step_done').map(({ result }) => result));
  return readStories(lines).map((story) => ({
    story,
    run: name,
    group: groupOf(story),
    review: reviews.get(story.id) ?? null,
    tried: tries?.get(story.id) ?? null,
    hasProbe: saved.has(`runs/${name}/probes/${story.id}/probe.mjs`),
  }));
}

function readNight(lines: readonly LogLine[]): NightNote[] {
  const starts = new Map<string | null, number>();
  for (const { noteId, time } of lines) if (!starts.has(noteId)) starts.set(noteId, Date.parse(time));
  return readStories(lines).map((story) => ({ story, group: groupOf(story), startedAt: starts.get(story.id)! }));
}

function groupOf({ result }: Story): GroupKey {
  const verdicts = (group: (typeof GROUPS)[number]): readonly Verdict[] => group.verdicts;
  return GROUPS.find((group) => result !== null && verdicts(group).includes(result.verdict))?.key ?? 'none';
}

/** The patches to look at first: `castoff report` calls the same ones ready. */
export function isReady({ group, review }: PageNote): boolean {
  return group === 'healed' && review?.result === 'ready_to_propose';
}
