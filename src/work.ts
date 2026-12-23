import { setTimeout as sleep } from 'node:timers/promises';
import type { NightLog } from './night-log.ts';
import { WaitError } from './waiting.ts';

export interface WorkOptions {
  /** The night log, or something else that can be told the same. */
  log: Pick<NightLog, 'write' | 'wait'>;
  about: { noteId?: string; role: string };
  /** How long to wait before a limit or the network is tried again, unless the error knows better. */
  waitMs: number;
  signal?: AbortSignal | undefined;
  /** Called around each wait. */
  onWait?: (waits: boolean) => void;
}

/** Logs a step, and tries it again after a wait for as long as a limit or the network stops it. */
export async function work<T>(
  { log, about, waitMs, signal, onWait }: WorkOptions,
  action: () => Promise<{ output: T; summary: unknown }>,
): Promise<T> {
  log.write({ ...about, event: 'step_start' });
  for (;;) {
    try {
      const { output, summary } = await action();
      log.write({ ...about, event: 'step_done', result: summary });
      return output;
    } catch (error) {
      try {
        if (!(error instanceof WaitError) || signal?.aborted) throw error;
        log.write({ ...about, event: 'held_up', result: error.message });
        onWait?.(true);
        const pause = () => sleep(error.waitMs ?? waitMs, undefined, signal === undefined ? {} : { signal });
        await log.wait(error.reason, pause, about);
        onWait?.(false);
      } catch (failure) {
        const reason = signal?.aborted ? signal.reason : failure;
        log.write({ ...about, event: 'step_failed', result: errorText(reason) });
        throw reason;
      }
    }
  }
}

export function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** The night log stays as it is, so waits are only told on the screen. */
export function sayWaits(say: (line: string) => void): WorkOptions['log'] {
  return {
    write: ({ event, noteId, result }) => {
      if (event === 'held_up') say(`${noteId}: ${oneLine(String(result)).slice(0, 300)}`);
    },
    wait: async (reason, until, about) => {
      say(`${about?.noteId}: waiting (${reason})`);
      return until();
    },
  };
}

export function oneLine(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}
