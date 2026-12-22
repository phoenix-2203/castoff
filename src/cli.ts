#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { crewStatus, runCrew } from './crew.ts';
import { readNotesFile } from './notes.ts';

const USAGE = `Usage:
  castoff run --notes <file>   work through the notes, or continue a run that was stopped
                               (the file must be inside the project folder)
  castoff status               show each note and its verdict`;

try {
  const { values, positionals } = parseArgs({ options: { notes: { type: 'string' } }, allowPositionals: true });
  const [command, ...rest] = positionals;
  const root = process.cwd();
  if (command === 'run' && values.notes !== undefined && rest.length === 0) {
    await runCrew({ root, notes: readNotesFile(root, values.notes), say: console.log });
  } else if (command === 'status' && values.notes === undefined && rest.length === 0) {
    for (const line of await crewStatus(root)) console.log(line);
  } else {
    throw new Error(USAGE);
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
