import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { FileWorkflowRunStore } from '@future-agi/omega-core';

/** Everything the crew saves, except its logs and results. Git-ignored. */
export function stateDir(root: string): string {
  return join(root, '.castoff');
}

/** Opens Omega's run store in the state folder. */
export function openStore(root: string): FileWorkflowRunStore {
  const dir = stateDir(root);
  mkdirSync(dir, { recursive: true });
  // Omega encrypts the store with a key from its home folder. Keep the key with the state it opens.
  process.env['OMEGA_HOME'] = join(dir, 'omega');
  return new FileWorkflowRunStore(join(dir, 'runs.json'));
}
