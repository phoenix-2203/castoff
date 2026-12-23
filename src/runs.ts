import { readFileSync, realpathSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { parseLog } from './clock.ts';
import type { LogLine } from './clock.ts';

export interface SavedRun {
  name: string;
  dir: string;
  lines: LogLine[];
}

/** Whether the last process that worked on it came to its own end. */
export function isFinished({ lines }: SavedRun): boolean {
  return lines.findLast(({ event }) => ['start', 'resume', 'stop'].includes(event))?.event === 'stop';
}

/** Reads the night log of a run, named by its folder in `runs/`. Nothing outside that folder is read. */
export function readRun(root: string, name: string): SavedRun {
  const runs = realpathSync(join(root, 'runs'));
  const dir = realpathSync(resolve(runs, name.replace(/^runs\//, '')));
  if (!dir.startsWith(runs + sep)) throw new Error(`not a run in the runs folder: ${name}`);
  const file = realpathSync(join(dir, 'night.jsonl'));
  if (!file.startsWith(dir + sep)) throw new Error(`the night log is not in its run folder: ${name}`);
  return { name: dir.slice(runs.length + 1), dir, lines: parseLog(readFileSync(file, 'utf8')) };
}
