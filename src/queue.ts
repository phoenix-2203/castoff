import { existsSync } from 'node:fs';
import { join, relative } from 'node:path';
import { NightLog } from './night-log.ts';
import { readNotesFile } from './notes.ts';
import type { Note } from './notes.ts';
import { saveFile } from './prover.ts';
import { Scout } from './scout.ts';
import type { ScoutOptions } from './scout.ts';
import { prepareState, stateDir } from './state.ts';

/** Where the Scout keeps the notes it found, from the project folder. */
export const QUEUE_FILE = 'notes/queue.json';
/** Always worked on first. */
const FIRST_FILE = 'notes/known-case.json';
const WAIT_MS = 5 * 60_000;

/** The saved queue. A new one starts with the known real case. */
export function readQueue(root: string): Note[] {
  const has = (file: string) => existsSync(join(root, file));
  const first = has(FIRST_FILE) ? readNotesFile(root, FIRST_FILE) : [];
  return addToQueue(first, has(QUEUE_FILE) ? readNotesFile(root, QUEUE_FILE) : []);
}

/** Notes from a person have no rank and stay first. The rest go by rank, best first. */
export function addToQueue(queue: readonly Note[], found: readonly Note[]): Note[] {
  const notes = new Map([...queue, ...found].map((note) => [placeOf(note), note]));
  for (const note of queue) if (note.rank === undefined) notes.set(placeOf(note), note);
  const rankOf = ({ rank }: Note) => rank ?? Infinity;
  return [...notes.values()].sort((a, b) => (rankOf(a) === rankOf(b) ? 0 : rankOf(b) - rankOf(a)));
}

/** The same bug in the same file is the same note, whatever its id. */
function placeOf({ repo, path, url }: Note): string {
  return `${repo} ${path} ${url}`;
}

export async function saveQueue(root: string, queue: readonly Note[]): Promise<void> {
  await saveFile(join(root, QUEUE_FILE), `${JSON.stringify(queue, null, 2)}\n`);
}

export function openScout(root: string, options: Omit<ScoutOptions, 'stateFile' | 'waitMs'>): Scout {
  return new Scout({ ...options, waitMs: WAIT_MS, stateFile: join(stateDir(root), 'scout.json') });
}

export interface FillOptions extends Pick<ScoutOptions, 'queries' | 'searchEveryMs'> {
  root: string;
  target: number;
  say: (line: string) => void;
}

/** Searches until the queue has enough notes, or until every search is done. Running it again goes on. */
export async function fillQueue({ root, target, say, ...options }: FillOptions): Promise<void> {
  prepareState(root);
  const log = NightLog.start(join(root, 'runs'), { label: 'scout-' });
  say(`log: ${relative(root, log.file)}`);
  const scout = openScout(root, { log, ...options });
  let queue = readQueue(root);
  while (queue.length < target && !scout.isDone) {
    const before = queue.length;
    await scout.next(async (found) => {
      queue = addToQueue(queue, found);
      await saveQueue(root, queue);
    });
    if (queue.length > before) say(`${queue.length} notes`);
  }
  await saveQueue(root, queue);
  const reason = queue.length >= target ? 'the queue is full' : 'every search is done';
  log.stop({ reason, notes: queue.length });
  say(`stopped: ${reason}, ${queue.length} notes in ${QUEUE_FILE}`);
}
