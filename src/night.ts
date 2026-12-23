import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, realpathSync, renameSync, rmSync, statfsSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { acquireProcessClaim, ProcessClaimBusyError } from '@future-agi/omega-core';
import type { ProcessClaim } from '@future-agi/omega-core';
import { NightLog } from './night-log.ts';
import { stateDir } from './state.ts';

const MIN_FREE_BYTES = 4 * 1024 ** 3;

/** The run that is going on, or the last one. */
export interface Night {
  log: string;
  stopped: boolean;
  rehearsal: boolean;
  /** The hard limit, as an ISO time. */
  stopAt: string | null;
  /** The run that this one rechecks. Null for any other, and absent in state from before it existed. */
  recheck?: string | null;
  /** The ids of the notes of a recheck that does only some. Null or absent for any other run. */
  only?: string[] | null;
}

export interface NightOptions extends Pick<Night, 'rehearsal' | 'stopAt' | 'recheck' | 'only'> {
  /** Goes on with the last run even when it was not killed. */
  reopen: boolean;
  /** For the start line of the log. */
  details: Record<string, unknown>;
}

/**
 * Starts a new run, or continues the last one when that was killed. A rehearsal only continues a rehearsal,
 * a recheck only a recheck of the same notes of the same run, and a real run only a real run.
 */
export function openNight(root: string, options: NightOptions): { log: NightLog; night: Night; continued: boolean } {
  const { rehearsal, stopAt, reopen, details, recheck = null, only = null } = options;
  const last = readNight(root);
  const kindOf = (night: Pick<Night, 'rehearsal' | 'recheck' | 'only'>) => JSON.stringify([night.rehearsal, night.recheck ?? null, night.only ?? null]);
  if (last !== null && kindOf(last) === kindOf(options) && (reopen || !last.stopped) && existsSync(last.log)) {
    // Starting a killed run again must not move the hard limit it had.
    const night = { ...last, stopped: false, stopAt: last.stopped ? stopAt : (last.stopAt ?? stopAt) };
    saveNight(root, night);
    return { log: NightLog.resume(last.log), night, continued: true };
  }
  const label = rehearsal ? 'rehearsal-' : '';
  const log = NightLog.start(join(root, 'runs'), { label, result: { ...details, rehearsal, stopAt } });
  const night = { log: log.file, stopped: false, rehearsal, stopAt, recheck, only };
  saveNight(root, night);
  return { log, night, continued: false };
}

export function readNight(root: string): Night | null {
  const file = join(stateDir(root), 'night.json');
  return existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as Night) : null;
}

export function saveNight(root: string, night: Night): void {
  const file = join(stateDir(root), 'night.json');
  writeFileSync(`${file}.tmp`, JSON.stringify(night));
  renameSync(`${file}.tmp`, file);
}

/** What a lock stands for. The crew, a recheck and a review share one, because all of them clear the same work folder. */
const LOCKS = { crew: 'lock', try: 'try.lock' };

/** Omega's claim takes over the lock of a process that is gone, and refuses any other. */
export function takeLock(root: string, holder: keyof typeof LOCKS = 'crew'): ProcessClaim {
  try {
    return acquireProcessClaim(join(stateDir(root), LOCKS[holder]));
  } catch (error) {
    if (!(error instanceof ProcessClaimBusyError)) throw error;
    if (error.reason === 'live-owner') throw new Error(`another ${holder} is running (process ${error.owner?.pid})`);
    throw new Error(`the lock ${error.filePath} cannot be taken over (${error.reason}). Delete it if no ${holder} is running`);
  }
}

export function describeCrew(root: string, night: Night): string {
  if (night.stopped) return 'stopped';
  try {
    const { pid } = JSON.parse(readFileSync(join(stateDir(root), LOCKS.crew), 'utf8')) as { pid: number };
    process.kill(pid, 0);
    return `running (process ${pid})`;
  } catch {
    return 'was stopped half way, run the same command again to continue';
  }
}

/** An empty temp folder that is the same for each run, so what a killed crew left behind is found and cleared. */
export function freshWorkDir(root: string, say: (line: string) => void): string {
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

/** Why no new note may be taken now: the disk is nearly full. Null when there is room. */
export function diskProblem(free: number): string | null {
  return free < MIN_FREE_BYTES ? `less than 4 GB of free disk (${(free / 1024 ** 3).toFixed(1)} GB)` : null;
}

export function freeDisk(root: string): number {
  const { bavail, bsize } = statfsSync(root);
  return bavail * bsize;
}

/** Keeps a Mac awake for as long as this process lives. */
export function stayAwake(log: NightLog): void {
  if (process.platform !== 'darwin') return;
  const child = spawn('/usr/bin/caffeinate', ['-ims', '-w', String(process.pid)], { stdio: 'ignore', detached: true });
  // Without a process number it did not start, and the log says so.
  child.on('error', () => {});
  child.unref();
  log.write({ event: 'caffeinate', result: child.pid === undefined ? 'did not start' : { pid: child.pid } });
}

/** The next time the clock on the wall shows this, such as 07:30. */
export function nextLocalTime(text: string, now: Date): Date {
  const match = /^(\d{1,2}):(\d{2})$/.exec(text);
  const [hours, minutes] = [Number(match?.[1]), Number(match?.[2])];
  if (match === null || hours > 23 || minutes > 59) throw new Error(`not a time such as 07:30: ${text}`);
  const time = new Date(now);
  time.setHours(hours, minutes, 0, 0);
  if (time <= now) time.setDate(time.getDate() + 1);
  return time;
}
