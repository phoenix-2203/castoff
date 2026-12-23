import { mkdir, readFile, rm } from 'node:fs/promises';
import { devNull } from 'node:os';
import { join } from 'node:path';
import { showDuration } from './clock.ts';
import { run } from './process.ts';
import { commandError } from './waiting.ts';

/** A copy of someone else's project, only to be read. Nothing in it is ever run. */
export interface Project {
  /** The commit it is a copy of. */
  commit: string;
  /** Every ordinary file. Links and submodules are left out. */
  files: ReadonlySet<string>;
  /** The text of one of these files, null for any other path. */
  read(path: string): Promise<string | null>;
}

export interface CloneRequest {
  repo: string;
  /** Null for the default branch. */
  commit: string | null;
  /** An empty folder of the caller, who also removes it. */
  temp: string;
  limitMs?: number;
}

const CLONE_MS = 5 * 60_000;
const COMMIT = /^[0-9a-f]{40}(?:[0-9a-f]{24})?$/;

/** `core.symlinks` is off, so git writes a link as a small text file and nothing can lead out of the folder. */
const GIT_CONFIG = {
  'core.symlinks': 'false',
  'core.hooksPath': devNull,
  'core.fsmonitor': 'false',
  'core.autocrlf': 'false',
  'submodule.recurse': 'false',
  'fetch.recurseSubmodules': 'false',
  'gc.auto': '0',
  'maintenance.auto': 'false',
};

/** Git with none of our settings, logins, hooks or filters. Without its filter, Git LFS downloads nothing. */
export function gitEnv(temp: string): Record<string, string> {
  const config = Object.entries(GIT_CONFIG).flatMap(([key, value], i) => [
    [`GIT_CONFIG_KEY_${i}`, key],
    [`GIT_CONFIG_VALUE_${i}`, value],
  ]);
  return {
    PATH: process.env['PATH'] ?? '',
    HOME: temp,
    LC_ALL: 'C',
    GIT_CONFIG_GLOBAL: devNull,
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_ATTR_NOSYSTEM: '1',
    GIT_TERMINAL_PROMPT: '0',
    GIT_LFS_SKIP_SMUDGE: '1',
    GIT_ALLOW_PROTOCOL: 'https',
    // A repo above the temp folder has nothing to do with this.
    GIT_CEILING_DIRECTORIES: temp,
    GIT_CONFIG_COUNT: String(Object.keys(GIT_CONFIG).length),
    ...Object.fromEntries(config),
  };
}

/** Gets one commit of a project, without its history. It throws a WaitError when waiting helps. */
export async function cloneProject({ repo, commit, temp, limitMs = CLONE_MS }: CloneRequest, signal?: AbortSignal): Promise<Project> {
  const dir = join(temp, 'project');
  const url = `https://github.com/${repo}.git`;
  const deadline = Date.now() + limitMs;
  const git = async (...args: string[]) => {
    const timeoutMs = Math.max(1, deadline - Date.now());
    const result = await run('git', args, { cwd: dir, env: gitEnv(temp), timeoutMs, signal, maxOutput: Infinity });
    if (result.timedOut) throw new Error(`the clone of ${repo} took longer than ${showDuration(limitMs)}`);
    // The name of a project can have words in it that would read as a limit.
    if (result.exitCode !== 0) throw commandError(`git ${args[0]} for the clone failed`, result.stderr.replaceAll(repo, 'the project'));
    return result.stdout;
  };

  await rm(dir, { recursive: true, force: true, maxRetries: 5 });
  await mkdir(dir, { recursive: true });
  await git('init', '--quiet', '--template=');
  const wanted = commit !== null && COMMIT.test(commit) ? commit : 'HEAD';
  await git('fetch', '--quiet', '--depth=1', '--no-tags', '--no-recurse-submodules', url, wanted);
  await git('checkout', '--quiet', '--detach', 'FETCH_HEAD');
  const files = listFiles(await git('ls-files', '--stage', '-z'));
  return {
    commit: (await git('rev-parse', 'HEAD')).trim(),
    files,
    read: async (path) => (files.has(path) ? readFile(join(dir, path), 'utf8') : null),
  };
}

/** Each entry is `<mode> <hash> <stage>\t<path>`. A mode that starts with 100 is an ordinary file. */
function listFiles(listing: string): Set<string> {
  const entries = listing.split('\0').filter((entry) => entry.startsWith('100'));
  return new Set(entries.map((entry) => entry.slice(entry.indexOf('\t') + 1)));
}
