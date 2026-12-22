#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { describeClock, readClock } from './clock.ts';
import { crewStatus, runCrew } from './crew.ts';
import { readNotesFile } from './notes.ts';
import { fillQueue } from './queue.ts';
import { readRun } from './runs.ts';

const USAGE = `Usage:
  castoff scout [--target <n>] find real notes until notes/queue.json has this many, 300 if not said
  castoff run --notes <file>   work through the notes, or continue a run that was stopped
                               (the file must be inside the project folder)
  castoff status               show each note and its verdict
  castoff clock <run>          work out the strict clock of a run from its night log alone`;

try {
  const { values, positionals } = parseArgs({
    options: { notes: { type: 'string' }, target: { type: 'string' } },
    allowPositionals: true,
  });
  const [command, ...rest] = positionals;
  const root = process.cwd();
  if (command === 'run' && values.notes !== undefined && rest.length === 0) {
    await runCrew({ root, notes: readNotesFile(root, values.notes), say: console.log });
  } else if (command === 'scout' && rest.length === 0) {
    const target = Number(values.target ?? 300);
    if (!Number.isInteger(target) || target < 1) throw new Error(`not a number of notes: ${values.target}`);
    await fillQueue({ root, target, say: console.log });
  } else if (command === 'clock' && rest.length === 1 && values.notes === undefined) {
    for (const line of describeClock(readClock(readRun(root, rest[0]!).lines))) console.log(line);
  } else if (command === 'status' && values.notes === undefined && rest.length === 0) {
    for (const line of await crewStatus(root)) console.log(line);
  } else {
    throw new Error(USAGE);
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
