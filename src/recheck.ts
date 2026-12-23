import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { join, sep } from 'node:path';
import { runCrew } from './crew.ts';
import type { CrewOptions, RecheckedRun, VerdictCounts } from './crew.ts';
import type { Note } from './notes.ts';
import { isFinished, readRun } from './runs.ts';
import type { SavedRun } from './runs.ts';
import { openStore } from './state.ts';
import { readStories } from './stories.ts';
import type { Story } from './stories.ts';
import type { Verdict } from './verdict.ts';
import { savedRun } from './workflow.ts';
import type { SavedProbe } from './workflow.ts';

export interface RecheckOptions extends Omit<CrewOptions, 'notes' | 'recheck' | 'rehearsal' | 'scout'> {
  /** The finished run, named by its folder in `runs/`. */
  run: string;
  /** Only the notes of that run with one of these ids. All of them if not said. */
  only?: readonly string[];
}

/** These can come out differently with more versions. */
const JUDGE_AGAIN: ReadonlySet<Verdict> = new Set(['not_reproduced', 'could_not_tell', 'error', 'still_broken']);

/** A new run of the notes of a finished one that can get another verdict now. The first run is only read. */
export async function recheckRun({ run, only, ...options }: RecheckOptions): Promise<void> {
  const { root, say } = options;
  const first = readRun(root, run);
  if (!isFinished(first)) throw new Error(`the run ${first.name} is not finished`);

  const notes: Note[] = [];
  const saved = new Map<string, SavedProbe>();
  const [before, leftOutBefore]: VerdictCounts[] = [{}, {}];
  const stories = readStories(first.lines);
  for (const story of stories) {
    const verdict = story.result?.verdict ?? 'no verdict';
    const isAsked = only === undefined || only.includes(story.id);
    const start = isAsked ? chooseStart(story, readProbe(first, story.id)) : null;
    const counts = start === null ? leftOutBefore! : before!;
    counts[verdict] = (counts[verdict] ?? 0) + 1;
    if (start === null) continue;
    notes.push(await readNote(root, first.name, story.id));
    if (start !== 'from the start') saved.set(story.id, start);
  }
  const refused = only === undefined ? {} : nameRefused(only, stories, notes);
  const { notInRun = [], cannotDoAgain = [] } = refused;
  if (notInRun.length > 0) say(`left out, not in that run: ${notInRun.join(', ')}`);
  if (cannotDoAgain.length > 0) say(`left out, a recheck cannot do them again: ${cannotDoAgain.join(', ')}`);
  if (notes.length === 0) throw new Error(`no note of the run ${first.name} can be done again`);
  const leftOut = Object.values(leftOutBefore!).reduce((total, count) => total + count, 0);
  say(`recheck of ${first.name}: notes done again: ${notes.length}, left out: ${leftOut}`);
  const from = { run: first.name, leftOut, before: before!, leftOutBefore: leftOutBefore!, ...refused };
  await runCrew({ ...options, notes, recheck: { from, saved, only: only === undefined ? null : notes.map(({ id }) => id) } });
}

/** The ids that were asked for and are not done, by why not. */
function nameRefused(
  only: readonly string[],
  stories: readonly Story[],
  notes: readonly Note[],
): Pick<RecheckedRun, 'notInRun' | 'cannotDoAgain'> {
  const has = (all: readonly { id: string }[], wanted: string) => all.some(({ id }) => id === wanted);
  const notDone = only.filter((id) => !has(notes, id));
  return { notInRun: notDone.filter((id) => !has(stories, id)), cannotDoAgain: notDone.filter((id) => has(stories, id)) };
}

/** Where a note starts in a recheck: at the Judge with its saved probe, from the start, or not at all (null). */
export function chooseStart(story: Story, probe: string | null): SavedProbe | 'from the start' | null {
  const { result, versions, reading, commit } = story;
  if (result === null || versions === null) return null;
  const { packageName, extraPackages, currentFrom } = versions;
  if (result.verdict === 'cannot_test') {
    // The version of the package under test is looked up first, so an extra package was what stopped it.
    return Object.hasOwn(currentFrom, packageName) ? 'from the start' : null;
  }
  if (!JUDGE_AGAIN.has(result.verdict) || probe === null || reading === null) return null;
  const { current } = versions.versions;
  return { probe, reading, commit, current, extraPackages, currentFrom, hadRepair: story.hadRepair || Boolean(result.secondTry) };
}

function readProbe({ dir }: SavedRun, noteId: string): string | null {
  const file = join(dir, 'probes', noteId, 'probe.mjs');
  if (!existsSync(file)) return null;
  if (!realpathSync(file).startsWith(dir + sep)) throw new Error(`the probe of ${noteId} leads out of the folder of the run`);
  return readFileSync(file, 'utf8');
}

/** The log has no text of the note, but the saved state has the whole note. */
async function readNote(root: string, run: string, noteId: string): Promise<Note> {
  const record = await savedRun(openStore(root, run, noteId), noteId);
  if (record === undefined) throw new Error(`the state of ${noteId} in the run ${run} is gone, so its text is not known`);
  return record.input.input as unknown as Note;
}
