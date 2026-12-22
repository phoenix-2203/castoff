// What every probe needs, kept here once so that probes do not repeat it.
// The Judge copies this file next to each probe, which imports it as './probe-kit.mjs'.

const LIMIT_MS = 30_000;

/** Ends the probe with exit 2, which proves nothing either way. */
export function couldNotTell(reason, error) {
  console.log(`COULD NOT TELL: ${reason}`, error ?? '');
  process.exit(2);
}

/** Waits, so that delayed behaviour has time to show. */
export function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// Stops a probe that hangs. It does not keep one alive that is done.
setTimeout(() => couldNotTell(`no answer after ${LIMIT_MS / 1000} seconds`), LIMIT_MS).unref();
