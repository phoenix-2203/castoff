#!/usr/bin/env node
import { relative } from 'node:path';
import { parseArgs } from 'node:util';
import { describeClock, readClock } from './clock.ts';
import { crewStatus, runCrew } from './crew.ts';
import { nextLocalTime } from './night.ts';
import { readNotesFile } from './notes.ts';
import { PAGE_FILE, savePage } from './page.ts';
import { fillQueue } from './queue.ts';
import { recheckRun } from './recheck.ts';
import { saveReport } from './report.ts';
import { reviewRun } from './review.ts';
import { readRun } from './runs.ts';
import { tryRun } from './try.ts';

const USAGE = `Usage:
  castoff scout [--target <n>] find real notes until notes/queue.json has this many, 300 if not said
  castoff run                  work through the queue and go on finding notes, or continue a run that was killed
    --notes <file>             work on these notes only (the file must be inside the project folder)
    --work-hours <n>           take no new note after this much working time in one stretch, 7 if not said
    --stop-at <hh:mm>          hard limit, in local time
    --rehearsal                label the run and its pull requests as a rehearsal
    --retry-errors             go on with the last run and do its notes that ended in error again
  castoff recheck <run>        judge the notes of a finished run again, on more versions, in a new run of its own
    --notes <file>             only the notes of that run whose id is in this file
    --work-hours, --stop-at and --retry-errors work as they do for castoff run
  castoff status               show each note of the last run and its verdict
  castoff report <run>         write the morning report of a run again, from its night log, its reviews and its tries
  castoff page <run> [<later run> ...]
                               write the morning page about finished runs, docs/index.html. The last run named has the say
  castoff review <run>         review the patches of a finished run, or go on with that after a kill
  castoff try <run>            try the patches of a finished run in their projects, on GitHub, or go on with that after a kill
  castoff clock <run>          work out the strict clock of a run from its night log alone`;

const root = process.cwd();
const say = console.log;

interface Values {
  notes?: string | undefined;
  target?: string | undefined;
  'work-hours'?: string | undefined;
  'stop-at'?: string | undefined;
  rehearsal?: boolean | undefined;
  'retry-errors'?: boolean | undefined;
}

interface Command {
  options: readonly (keyof Values)[];
  /** How many words follow the command. */
  words: number;
  /** More words than that may follow. */
  more?: boolean;
  run(values: Values, words: readonly string[]): Promise<void> | void;
}

const COMMANDS: Record<string, Command> = {
  scout: {
    options: ['target'],
    words: 0,
    run: ({ target = '300' }) => fillQueue({ root, target: positive('--target', target), say }),
  },
  run: {
    options: ['notes', 'work-hours', 'stop-at', 'rehearsal', 'retry-errors'],
    words: 0,
    run: ({ notes, 'work-hours': workHours = '7', 'stop-at': stopAt, rehearsal = false, 'retry-errors': retryErrors = false }) =>
      runCrew({
        root,
        say,
        ...(notes === undefined ? {} : { notes: readNotesFile(root, notes) }),
        ...readLimits(workHours, stopAt),
        rehearsal,
        retryErrors,
      }),
  },
  recheck: {
    options: ['notes', 'work-hours', 'stop-at', 'retry-errors'],
    words: 1,
    run: ({ notes, 'work-hours': workHours = '7', 'stop-at': stopAt, 'retry-errors': retryErrors = false }, [run]) =>
      recheckRun({
        root,
        say,
        run: run!,
        ...(notes === undefined ? {} : { only: readNotesFile(root, notes).map(({ id }) => id) }),
        ...readLimits(workHours, stopAt),
        retryErrors,
      }),
  },
  status: {
    options: [],
    words: 0,
    run: async () => {
      for (const line of await crewStatus(root)) say(line);
    },
  },
  report: {
    options: [],
    words: 1,
    run: (_values, [run]) => {
      const { file, firstLine } = saveReport(root, run!);
      say(`${relative(root, file)}\n${firstLine}`);
    },
  },
  page: {
    options: [],
    words: 1,
    more: true,
    run: (_values, runs) => {
      const numbers = savePage(root, runs);
      for (const line of [PAGE_FILE, ...numbers]) say(line);
    },
  },
  review: {
    options: [],
    words: 1,
    run: (_values, [run]) => reviewRun({ root, run: run!, say }),
  },
  try: {
    options: [],
    words: 1,
    run: (_values, [run]) => tryRun({ root, run: run!, say }),
  },
  clock: {
    options: [],
    words: 1,
    run: (_values, [run]) => {
      for (const line of describeClock(readClock(readRun(root, run!).lines))) say(line);
    },
  },
};

function readLimits(workHours: string, stopAt: string | undefined): { workHours: number; stopAt: Date | null } {
  return { workHours: positive('--work-hours', workHours), stopAt: stopAt === undefined ? null : nextLocalTime(stopAt, new Date()) };
}

function positive(name: string, text: string): number {
  const number = Number(text);
  if (!(number > 0 && number < Infinity)) throw new Error(`${name} must be a number above 0, not ${text}`);
  return number;
}

try {
  const { values, positionals } = parseArgs({
    options: {
      notes: { type: 'string' },
      target: { type: 'string' },
      'work-hours': { type: 'string' },
      'stop-at': { type: 'string' },
      rehearsal: { type: 'boolean' },
      'retry-errors': { type: 'boolean' },
    },
    allowPositionals: true,
  });
  const [name = '', ...words] = positionals;
  const command = Object.hasOwn(COMMANDS, name) ? COMMANDS[name]! : null;
  const isKnown = (option: string) => command?.options.includes(option as keyof Values) === true;
  const isCount = (number: number) => words.length === number || (command?.more === true && words.length > number);
  if (command === null || !isCount(command.words) || !Object.keys(values).every(isKnown)) throw new Error(USAGE);
  await command.run(values, words);
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
