import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import type { Note } from './notes.ts';
import { run } from './process.ts';
import { saveFile } from './prover.ts';
import { asData, DATA_RULE, editWithTirion } from './tirion.ts';
import type { TirionOptions } from './tirion.ts';

/** Has Tirion take the workaround out of a copy of the file. Saves the change at `patchFile` and returns what Tirion said. */
export async function writeRemovalPatch(
  { note, source, bug, patchFile }: { note: Note; source: string; bug: string; patchFile: string },
  { workDir, ...options }: TirionOptions & { workDir: string },
): Promise<string> {
  const dir = await mkdtemp(join(workDir, 'remover-'));
  try {
    // git names the two sides of a patch a/ and b/.
    const [before, after] = [join('a', note.path), join('b', note.path)];
    for (const file of [before, after]) {
      await mkdir(join(dir, dirname(file)), { recursive: true });
      await writeFile(join(dir, file), source);
    }
    const answer = await editWithTirion(join(dir, 'b'), removerPrompt(note, bug), options);

    const edited = await readFile(join(dir, after), 'utf8').catch(() => null);
    if (edited === null) throw new Error(`Tirion deleted ${note.path}. It said: ${answer}`);
    if (edited === source) throw new Error(`Tirion changed nothing. It said: ${answer}`);
    if (edited.includes(note.url)) throw new Error(`the note is still in the file. Tirion said: ${answer}`);
    await saveFile(patchFile, await diff(dir, before, after));
    return answer;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

async function diff(cwd: string, before: string, after: string): Promise<string> {
  const args = ['diff', '--no-index', '--no-prefix', '--no-color', '--no-ext-diff', '--', before, after];
  const env = { PATH: process.env['PATH'] ?? '', HOME: cwd };
  const result = await run('git', args, { cwd, env, timeoutMs: 60_000, maxOutput: Infinity });
  // 1 means the files differ, which was checked before.
  if (result.exitCode !== 1) throw new Error(`git diff exited ${result.exitCode}: ${result.stderr}`);
  return result.stdout;
}

export function removerPrompt(note: Note, bug: string): string {
  return `Edit one file, \`${note.path}\`, in the current folder. It works around a bug in a dependency. The version the project uses now has the fix, so the workaround can go.

${DATA_RULE}

${asData('NOTE IN THE FILE', `${note.text}\n${note.url}`)}

${asData('BUG THAT IS FIXED', bug)}

- Remove the workaround, and every comment that links to ${note.url}. The note can be there more than once: handle each place.
- Restore what the code would be without the workaround. For a skipped test, that means the test runs again.
- Remove imports and helpers that nothing uses any more.
- The fix can take effect a moment later instead of at once. Where the code checks the result right after the action, make it wait for the result in the way this file already does. If you cannot, say so in your answer.
- Change nothing else, and no other file.

You cannot run the project's tests. End with a short answer: what you removed, and anything a person should check.`;
}
