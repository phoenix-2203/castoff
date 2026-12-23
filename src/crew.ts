import { basename, dirname, relative } from 'node:path';
import { HOUR } from './clock.ts';
import type { NightLog } from './night-log.ts';
import { describeCrew, diskProblem, freeDisk, freshWorkDir, openNight, readNight, saveNight, stayAwake, takeLock } from './night.ts';
import type { Night } from './night.ts';
import type { Note } from './notes.ts';
import { addToQueue, openScout, readQueue, saveQueue } from './queue.ts';
import { saveReport } from './report.ts';
import { readRun } from './runs.ts';
import type { Scout, ScoutOptions } from './scout.ts';
import { forgetNote, openStore, prepareState } from './state.ts';
import { describeExitCodes } from './verdict.ts';
import { finishLatePull, runNote, savedResult, savedRun } from './workflow.ts';
import type { CrewContext, NoteResult, SavedProbe } from './workflow.ts';
import { errorText } from './work.ts';

export interface CrewOptions {
  /** The project folder. */
  root: string;
  /** The notes to work on. Without them it is the saved queue, and the Scout goes on finding more. */
  notes?: readonly Note[];
  say: (line: string) => void;
  /** No new note is taken after this much working time in one stretch. */
  workHours?: number;
  /** The hard limit. A note that is in progress then is cut off. */
  stopAt?: Date | null;
  rehearsal?: boolean;
  /** Goes on with the last run, and does its notes that ended in `error` again. */
  retryErrors?: boolean;
  /** Set when `notes` are those of an earlier run. */
  recheck?: Recheck;
  freeBytes?: () => number;
  waitMs?: number;
  scout?: Pick<ScoutOptions, 'queries' | 'searchEveryMs'>;
}

export interface Recheck {
  /** What the start line of the log says about it. */
  from: RecheckedRun;
  /** What the first run has of a note, by its id. A note without it is done from the start. */
  saved: ReadonlyMap<string, SavedProbe>;
  /** The ids of `notes` when only some notes were asked for, else null. */
  only: string[] | null;
}

/** Verdict to the number of notes that have it. */
export type VerdictCounts = Record<string, number>;

export interface RecheckedRun {
  run: string;
  /** How many notes of that run are not done again. */
  leftOut: number;
  /** The verdicts that run gave to the notes that are done again, and to the ones left out. */
  before: VerdictCounts;
  leftOutBefore: VerdictCounts;
  /** Ids that were asked for but are not in that run. Absent when no notes were named. */
  notInRun?: string[];
  /** Ids that were asked for and are in that run, but that a recheck cannot do again. Part of `leftOut`. */
  cannotDoAgain?: string[];
}

export const NOTE_MS = 25 * 60_000;
export const NOTE_WAIT_MS = 90 * 60_000;
export const WAIT_MS = 5 * 60_000;
const GATE = { pollMs: 10_000, limitMs: 10 * 60_000 };
const DEFAULT_WORK_HOURS = 7;
/** With fewer notes than this left, the Scout searches beside the work. */
const NOTES_AHEAD = 30;

/** Works through the notes one at a time. A run that was killed continues from its last saved step. */
export async function runCrew(options: CrewOptions): Promise<void> {
  const { root, say, recheck, rehearsal = false, retryErrors = false, stopAt = null, workHours = DEFAULT_WORK_HOURS } = options;
  const details = { workHours, notes: options.notes === undefined ? 'queue' : options.notes.length };
  prepareState(root);
  const lock = takeLock(root);
  try {
    const workDir = freshWorkDir(root, say);
    const { log, night, continued } = openNight(root, {
      rehearsal,
      stopAt: stopAt?.toISOString() ?? null,
      reopen: retryErrors,
      recheck: recheck?.from.run ?? null,
      only: recheck?.only ?? null,
      details: recheck === undefined ? details : { ...details, recheck: recheck.from },
    });
    say(`log: ${relative(root, log.file)}`);
    if (continued) say('continuing the last run');
    stayAwake(log);
    const reason = await new Crew(options, { log, night, workDir }).work();
    log.stop({ reason });
    saveNight(root, { ...night, stopped: true });
    say(`stopped: ${reason}`);
    const { file, firstLine } = saveReport(root, basename(dirname(log.file)));
    say(`report: ${relative(root, file)}\n${firstLine}`);
  } finally {
    lock.release();
  }
}

class Crew {
  readonly #options: CrewOptions;
  readonly #log: NightLog;
  readonly #runDir: string;
  readonly #run: string;
  readonly #workDir: string;
  readonly #stopAt: number;
  readonly #scout: Scout | null;
  readonly #abort = new AbortController();
  readonly #finished = new Set<string>();
  /** Healed notes whose pull request had no complete result yet. */
  readonly #late = new Map<string, NoteResult>();
  #queue: Note[];
  #noteWaits = false;
  #scouting: Promise<void> | null = null;
  #lateChecks: Promise<void> = Promise.resolve();

  constructor(options: CrewOptions, { log, night, workDir }: { log: NightLog; night: Night; workDir: string }) {
    this.#options = options;
    this.#log = log;
    this.#runDir = dirname(log.file);
    this.#run = basename(this.#runDir);
    this.#workDir = workDir;
    this.#stopAt = night.stopAt === null ? Infinity : Date.parse(night.stopAt);
    this.#queue = [...(options.notes ?? readQueue(options.root))];
    this.#scout = options.notes === undefined ? openScout(options.root, { log, signal: this.#abort.signal, ...options.scout }) : null;
  }

  /** Returns why it stopped. */
  async work(): Promise<string> {
    const timer = setInterval(() => this.#checkHardLimit(), 1000);
    timer.unref();
    try {
      await this.#readEarlierResults();
      return await this.#workThroughQueue();
    } finally {
      clearInterval(timer);
      // What the Scout still does is no use any more.
      this.#abort.abort(new Error('the run has ended'));
      await this.#scouting;
      this.#checkLatePulls();
      await this.#lateChecks;
    }
  }

  async #workThroughQueue(): Promise<string> {
    for (;;) {
      const reason = this.#whyStop();
      if (reason !== null) return reason;
      this.#keepScouting();
      const note = this.#queue.find(({ id }) => !this.#finished.has(id));
      if (note !== undefined) await this.#workOn(note);
      else if (this.#scouting !== null) await this.#scouting;
      else return this.#scout === null ? 'all notes done' : 'all notes done, and every search is done';
    }
  }

  #whyStop(): string | null {
    const { workHours = DEFAULT_WORK_HOURS, root, freeBytes = () => freeDisk(root) } = this.#options;
    if (Date.now() >= this.#stopAt) return 'the hard limit of --stop-at';
    if (this.#log.workingMs >= workHours * HOUR) return `${workHours} hours of working time`;
    return diskProblem(freeBytes());
  }

  #checkHardLimit(): void {
    if (Date.now() >= this.#stopAt) this.#abort.abort(new Error('the hard limit of --stop-at'));
  }

  /** Notes this run finished before it was killed are not done again. */
  async #readEarlierResults(): Promise<void> {
    const { root, retryErrors = false } = this.#options;
    for (const { id } of this.#queue) {
      const result = await savedResult(openStore(root, this.#run, id), id);
      if (result === null) continue;
      if (retryErrors && result.verdict === 'error') {
        forgetNote(root, this.#run, id);
        this.#log.write({ noteId: id, event: 'retry', result: result.reason });
        continue;
      }
      this.#log.write({ noteId: id, event: 'already_done', result: { ...result } });
      this.#finish(id, result);
    }
  }

  async #workOn(note: Note): Promise<void> {
    const { root, say } = this.#options;
    const store = openStore(root, this.#run, note.id);
    const resumed = (await savedRun(store, note.id)) !== undefined;
    const { repo, path, url } = note;
    this.#log.write({ noteId: note.id, event: resumed ? 'note_resume' : 'note_start', result: { repo, path, url } });
    say(`${note.id}: ${resumed ? 'continuing' : 'started'}`);
    const result = await runNote(note, this.#contextFor(store), this.#options.recheck?.saved.get(note.id));
    this.#noteWaits = false;
    if (this.#abort.signal.aborted) {
      this.#log.write({ noteId: note.id, event: 'cut_off', result: errorText(this.#abort.signal.reason) });
      return;
    }
    this.#log.write({ noteId: note.id, event: 'verdict', result: { ...result } });
    this.#finish(note.id, result);
  }

  #contextFor(store: CrewContext['store']): CrewContext {
    return {
      root: this.#options.root,
      run: this.#run,
      runDir: this.#runDir,
      workDir: this.#workDir,
      store,
      log: this.#log,
      waitMs: this.#options.waitMs ?? WAIT_MS,
      noteMs: NOTE_MS,
      noteWaitMs: NOTE_WAIT_MS,
      gate: GATE,
      rehearsal: this.#options.rehearsal ?? false,
      signal: this.#abort.signal,
      onWait: (waits) => this.#onWait(waits),
    };
  }

  #finish(id: string, result: NoteResult): void {
    this.#finished.add(id);
    if (result.gate?.isLate === true) this.#late.set(id, result);
    for (const line of describeResult(id, result)) this.#options.say(line);
  }

  /** While a note waits for a limit, there is work that needs no model. */
  #onWait(waits: boolean): void {
    this.#noteWaits = waits;
    if (!waits) return;
    this.#keepScouting();
    this.#checkLatePulls();
  }

  /** Searches beside the work, while a note waits or when few notes are left. */
  #keepScouting(): void {
    const scout = this.#scout;
    if (scout === null || scout.isDone || this.#scouting !== null || this.#abort.signal.aborted) return;
    const left = this.#queue.length - this.#finished.size;
    if (!this.#noteWaits && left >= NOTES_AHEAD) return;
    this.#scouting = this.#search(scout).finally(() => {
      this.#scouting = null;
      this.#keepScouting();
    });
  }

  async #search(scout: Scout): Promise<void> {
    try {
      await scout.next(async (found) => {
        this.#queue = addToQueue(this.#queue, found);
        await saveQueue(this.#options.root, this.#queue);
      });
    } catch {
      // The Scout has logged it. The next search goes on without this one.
    }
  }

  /** A result that came too late for its note still decides about the pull request. */
  #checkLatePulls(): void {
    this.#lateChecks = this.#lateChecks.then(async () => {
      for (const [id, result] of [...this.#late]) {
        const gate = await finishLatePull(id, result.gate!, this.#log);
        if (gate.isLate) continue;
        this.#late.delete(id);
        this.#options.say(`${id}: pull request ${gate.url}, ${gate.says}`);
      }
    });
  }
}

/** What the last run did so far, from its log. */
export async function crewStatus(root: string): Promise<string[]> {
  const night = readNight(root);
  if (night === null) return ['no crew has run here yet'];
  const run = basename(dirname(night.log));
  const lines = [`crew: ${describeCrew(root, night)}`, `log: ${relative(root, night.log)}`];
  const results = new Map<string, NoteResult | null>();
  for (const { event, noteId, result } of readRun(root, run).lines) {
    if (noteId === null) continue;
    if (event === 'note_start' || event === 'retry') results.set(noteId, null);
    if (event === 'verdict' || event === 'already_done') results.set(noteId, result as NoteResult);
  }
  for (const [id, result] of results) {
    if (result !== null) {
      lines.push(...describeResult(id, result));
      continue;
    }
    const steps = (await savedRun(openStore(root, run, id), id))?.run.checkpoints.at(-1)?.nextNodeIds;
    lines.push(`${id}: ${steps === undefined ? 'no step saved yet' : `next step is ${steps.join(', ')}`}`);
  }
  return lines;
}

function describeResult(id: string, { verdict, reason, patch, remarks, gate, secondTry }: NoteResult): string[] {
  const lines = [`${id}: ${verdict} (${reason})`];
  if (secondTry) {
    const outcome = secondTry.second === null ? 'the one repair changed nothing' : 'the probe was repaired once';
    lines.push(`  second try: ${outcome}, at first ${describeExitCodes(secondTry.first)}`);
  }
  if (patch !== null) lines.push(`  patch: ${patch} (the project's own tests were not run)`);
  if (remarks !== null) lines.push(`  remover: ${remarks.replaceAll('\n', '\n    ')}`);
  if (gate !== null) lines.push(`  pull request: ${gate.url ?? 'none'}, ${gate.says}`);
  return lines;
}
