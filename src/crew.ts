import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, realpathSync, renameSync, rmSync, statfsSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, relative } from 'node:path';
import { acquireProcessClaim, ProcessClaimBusyError } from '@future-agi/omega-core';
import type { ProcessClaim } from '@future-agi/omega-core';
import { NightLog } from './night-log.ts';
import type { Note } from './notes.ts';
import { openStore, stateDir } from './state.ts';
import { runNote, savedResult, savedRun } from './workflow.ts';
import type { NoteResult } from './workflow.ts';

export interface CrewOptions {
  /** The project folder. */
  root: string;
  notes: readonly Note[];
  say: (line: string) => void;
  freeBytes?: () => number;
}

/** The night that is running, or the last one. */
interface Night {
  log: string;
  notes: string[];
  stopped: boolean;
}

const NOTE_MS = 25 * 60_000;
const WAIT_MS = 5 * 60_000;
const GATE_POLL_MS = 10_000;
const GATE_LIMIT_MS = 10 * 60_000;
const MIN_FREE_BYTES = 4 * 1024 ** 3;

/** Works through the notes one at a time. A run that was killed continues from its last saved step. */
export async function runCrew({ root, notes, say, freeBytes = () => freeDisk(root) }: CrewOptions): Promise<void> {
  const store = openStore(root);
  const lock = takeLock(root);
  try {
    const workDir = freshWorkDir(root, say);
    const log = openLog(root, notes);
    say(`log: ${relative(root, log.file)}`);

    const counts: Record<string, number> = {};
    let stopReason = 'all notes done';
    for (const note of notes) {
      let result = await savedResult(store, note.id);
      if (result !== null) {
        log.write({ noteId: note.id, event: 'already_done', result: result.verdict });
      } else {
        const free = freeBytes();
        if (free < MIN_FREE_BYTES) {
          stopReason = `less than 4 GB of free disk (${(free / 1024 ** 3).toFixed(1)} GB)`;
          break;
        }
        const resumed = (await savedRun(store, note.id)) !== undefined;
        log.write({ noteId: note.id, event: resumed ? 'note_resume' : 'note_start' });
        say(`${note.id}: ${resumed ? 'continuing' : 'started'}`);
        const runDir = dirname(log.file);
        const gate = { pollMs: GATE_POLL_MS, limitMs: GATE_LIMIT_MS };
        const run = basename(runDir);
        result = await runNote(note, { root, run, runDir, workDir, store, log, waitMs: WAIT_MS, noteMs: NOTE_MS, gate });
        log.write({ noteId: note.id, event: 'verdict', result: { ...result } });
      }
      counts[result.verdict] = (counts[result.verdict] ?? 0) + 1;
      for (const line of describeResult(note.id, result)) say(line);
    }

    log.stop({ reason: stopReason, verdicts: counts });
    saveNight(root, { log: log.file, notes: notes.map(({ id }) => id), stopped: true });
    say(`stopped: ${stopReason}`);
  } finally {
    lock.release();
  }
}

/** One or more lines for each note of the last night, and whether a crew is at work. */
export async function crewStatus(root: string): Promise<string[]> {
  const night = readNight(root);
  if (night === null) return ['no crew has run here yet'];
  const store = openStore(root);
  const lines = [`crew: ${crewState(root, night)}`, `log: ${relative(root, night.log)}`];
  for (const id of night.notes) {
    const result = await savedResult(store, id);
    if (result !== null) {
      lines.push(...describeResult(id, result));
      continue;
    }
    const steps = (await savedRun(store, id))?.run.checkpoints.at(-1)?.nextNodeIds;
    lines.push(`${id}: ${steps === undefined ? 'no step saved yet' : `next step is ${steps.join(', ')}`}`);
  }
  return lines;
}

function describeResult(id: string, { verdict, reason, patch, remarks, gate }: NoteResult): string[] {
  const lines = [`${id}: ${verdict} (${reason})`];
  if (patch !== null) lines.push(`  patch: ${patch} (the project's own tests were not run)`);
  if (remarks !== null) lines.push(`  remover: ${remarks.replaceAll('\n', '\n    ')}`);
  if (gate !== null) lines.push(`  pull request: ${gate.url ?? 'none'}, ${gate.says}`);
  return lines;
}

function lockFile(root: string): string {
  return join(stateDir(root), 'lock');
}

/** Omega's claim takes over the lock of a process that is gone, and refuses any other. */
function takeLock(root: string): ProcessClaim {
  try {
    return acquireProcessClaim(lockFile(root));
  } catch (error) {
    if (!(error instanceof ProcessClaimBusyError)) throw error;
    if (error.reason === 'live-owner') throw new Error(`another crew is running (process ${error.owner?.pid})`);
    throw new Error(`the lock ${error.filePath} cannot be taken over (${error.reason}). Delete it if no crew is running`);
  }
}

function crewState(root: string, night: Night): string {
  if (night.stopped) return 'stopped';
  try {
    const { pid } = JSON.parse(readFileSync(lockFile(root), 'utf8')) as { pid: number };
    process.kill(pid, 0);
    return `running (process ${pid})`;
  } catch {
    return 'was stopped half way, run the same command again to continue';
  }
}

/** Starts a log for a new night, or continues the one of a night that was killed. */
function openLog(root: string, notes: readonly Note[]): NightLog {
  const last = readNight(root);
  const log =
    last !== null && !last.stopped && existsSync(last.log)
      ? NightLog.resume(last.log)
      : NightLog.start(join(root, 'runs'));
  saveNight(root, { log: log.file, notes: notes.map(({ id }) => id), stopped: false });
  return log;
}

function nightFile(root: string): string {
  return join(stateDir(root), 'night.json');
}

function readNight(root: string): Night | null {
  return existsSync(nightFile(root)) ? (JSON.parse(readFileSync(nightFile(root), 'utf8')) as Night) : null;
}

function saveNight(root: string, night: Night): void {
  const temporary = `${nightFile(root)}.tmp`;
  writeFileSync(temporary, JSON.stringify(night));
  renameSync(temporary, nightFile(root));
}

/** An empty temp folder that is the same for each run, so what a killed crew left behind is found and cleared. */
function freshWorkDir(root: string, say: (line: string) => void): string {
  const name = createHash('sha256').update(realpathSync(root)).digest('hex').slice(0, 12);
  const dir = join(realpathSync(tmpdir()), `castoff-work-${name}`);
  // Tirion outlives a crew that is killed, and would go on working next to the one that replaces it.
  // We hold the lock, so anything with this folder in its arguments is such a leftover.
  const { status } = spawnSync('/usr/bin/pkill', ['-KILL', '-f', dir]);
  if (status !== 0 && status !== 1) say('could not check for a Tirion left over from a killed run');
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { mode: 0o700 });
  return dir;
}

function freeDisk(root: string): number {
  const { bavail, bsize } = statfsSync(root);
  return bavail * bsize;
}
