import { setInterval as every } from 'node:timers/promises';

/**
 * Waits until `running` has done something, and fails when it ended without that. There is no limit in time: on a busy
 * machine that says nothing. It does not use `setTimeout`, so a test can hold that one.
 */
export async function until(what: string, running: Promise<unknown>, ready: () => boolean): Promise<void> {
  let end: string | null = null;
  running.then(
    (result) => (end = JSON.stringify(result) ?? 'without a result'),
    (error) => (end = String(error)),
  );
  for await (const _ of every(20)) {
    // Read first: what it did just before its end counts.
    const ended = end;
    if (ready()) return;
    if (ended !== null) throw new Error(`it ended before ${what}: ${ended}`);
  }
}
