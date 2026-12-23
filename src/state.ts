import { createHash } from 'node:crypto';
import { mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { FileWorkflowRunStore } from '@future-agi/omega-core';

/** Everything the crew saves, except its logs and results. Git-ignored. */
export function stateDir(root: string): string {
  return join(root, '.castoff');
}

/** Makes the state folder and points Omega at it. Call this before anything else that uses the state. */
export function prepareState(root: string): void {
  const dir = stateDir(root);
  mkdirSync(dir, { recursive: true });
  // Omega encrypts its stores with a key from its home folder. Keep the key with the state it opens.
  process.env['OMEGA_HOME'] = join(dir, 'omega');
}

/** Opens Omega's run store of one note in one run. A file each, so that a long night does not make every save slower. */
export function openStore(root: string, run: string, noteId: string): FileWorkflowRunStore {
  prepareState(root);
  return new FileWorkflowRunStore(join(noteDir(root, run, noteId), 'state.json'));
}

/** Where the Judge saves each version it has finished with this probe, inside one step of Omega's workflow. */
export function versionsFile(root: string, run: string, noteId: string, probe: string): string {
  const name = createHash('sha256').update(probe).digest('hex').slice(0, 16);
  return join(noteDir(root, run, noteId), `versions-${name}.json`);
}

/** Where `castoff try` saves the job that it has started for a note, until it has read the result. */
export function tryFile(root: string, run: string, noteId: string): string {
  return join(stateDir(root), 'tries', run, `${noteId}.json`);
}

/** Forgets one note of a run, so that it starts again. */
export function forgetNote(root: string, run: string, noteId: string): void {
  rmSync(noteDir(root, run, noteId), { recursive: true, force: true });
}

function noteDir(root: string, run: string, noteId: string): string {
  return join(stateDir(root), 'runs', run, noteId);
}
