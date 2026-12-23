import type { LogLine } from './clock.ts';
import type { GateOutcome, NoteResult } from './workflow.ts';

/** Everything the log says about one note. */
export interface Story {
  id: string;
  repo: string;
  path: string;
  url: string;
  /** The commit the note was read at. Null when the log does not have it. */
  commit: string | null;
  /** When the bug was fixed. Null when the log does not have it. */
  fixedAt: string | null;
  /** What the Reader answered. Null when the log does not have it. */
  reading: string | null;
  /** For a recheck: the probe came with its one repair already used up. */
  hadRepair: boolean;
  versions: Versions | null;
  /** What the last probe printed on each version. Null when the log does not have it. */
  said: { old: string; current: string } | null;
  /** Null while there is no verdict. */
  result: NoteResult | null;
}

export interface Versions {
  packageName: string;
  versions: { old: string; current: string };
  extraPackages: Record<string, string>;
  currentFrom: Record<string, string>;
}

/** Reads the story of each note from a night log, in the order they were started. */
export function readStories(lines: readonly LogLine[]): Story[] {
  const stories = new Map<string, Story>();
  for (const line of lines) {
    if (line.noteId === null) continue;
    const story = stories.get(line.noteId) ?? newStory(line.noteId);
    stories.set(line.noteId, story);
    if (line.event === 'step_done') readStep(story, line);
    else readEvent(story, line);
  }
  return [...stories.values()];
}

function newStory(id: string): Story {
  return { id, repo: '', path: '', url: '', commit: null, fixedAt: null, reading: null, hadRepair: false, versions: null, said: null, result: null };
}

function readEvent(story: Story, { event, result }: LogLine): void {
  if (event === 'note_start' || event === 'note_resume') Object.assign(story, result);
  if (event === 'verdict' || event === 'already_done') story.result = result as NoteResult;
  if (event === 'retry') story.result = null;
  if (event === 'late_result' && story.result !== null) story.result = { ...story.result, gate: result as GateOutcome };
}

function readStep(story: Story, { role, result }: LogLine): void {
  const has = (key: string) => Object.hasOwn(Object(result), key);
  if (role === 'reader' && typeof result === 'string') story.reading = result;
  // In a recheck no Reader takes part, and the answer of the first run is with the versions.
  if (role === 'historian' && has('reading')) {
    const { reading, hadRepair } = result as { reading: string; hadRepair: boolean };
    Object.assign(story, { reading, hadRepair });
  }
  if (role === 'historian' && has('currentFrom')) story.versions = result as Versions;
  if (role === 'historian' && has('fixedAt')) {
    const { commit = null, fixedAt } = result as { commit?: string; fixedAt: string | null };
    Object.assign(story, { commit, fixedAt });
  }
  if (role === 'judge' && has('said')) story.said = (result as { said: Story['said'] }).said;
  // The two versions that gave the verdict can be others than the two that were tried first.
  if (role === 'judge' && has('versions') && story.versions !== null) {
    story.versions = { ...story.versions, versions: (result as Versions).versions };
  }
}
