import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { gitEnv } from './clone.ts';
import { run } from './process.ts';

// The job that tries a patch on GitHub uses this file too. It has no packages there, so nothing here may need one.

/** The folder, then each one above it, up to the root of the project. */
export function foldersUpFrom(dir: string): string[] {
  return dir === '.' ? ['.'] : [dir, ...foldersUpFrom(dirname(dir))];
}

/** Applies the patch to a copy of the one file, so that the project stays as it is. */
export async function applyPatch(
  before: string,
  path: string,
  patch: string,
  temp: string,
  signal?: AbortSignal,
): Promise<{ text: string } | { problem: string }> {
  const dir = join(temp, 'patched');
  await rm(dir, { recursive: true, force: true });
  await mkdir(join(dir, dirname(path)), { recursive: true });
  await writeFile(join(dir, path), before);
  const options = { cwd: dir, env: gitEnv(temp), timeoutMs: 60_000, stdin: patch, signal };
  const result = await run('git', ['apply', '--whitespace=nowarn', '-'], options);
  if (result.exitCode !== 0) return { problem: result.stderr.trim() || `git apply exited ${result.exitCode}` };
  return { text: await readFile(join(dir, path), 'utf8') };
}
