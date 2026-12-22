import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { assertPackageName, npmEnv } from './judge.ts';
import { parseLink } from './notes.ts';
import type { Note } from './notes.ts';
import { run } from './process.ts';
import type { IssueFacts } from './verdict.ts';
import { isExactStable } from './versions.ts';
import { commandError } from './waiting.ts';

export type LinkedIssue = Pick<IssueFacts, 'kind' | 'state' | 'stateReason' | 'merged'> & {
  title: string;
  body: string;
  /** When it was closed, or merged for a pull request. Null while it is open. */
  fixedAt: string | null;
};

export interface Manifest {
  path: string;
  /** What `dependencies` and `devDependencies` ask for. */
  wanted: Record<string, string>;
}

export interface Source {
  /** The commit everything was read from. */
  commit: string;
  /** The file that holds the note. */
  text: string;
  /** Every package.json from the file's folder up to the root, nearest first. */
  manifests: Manifest[];
}

export type CurrentVersion = { version: string } | { problem: string };

const COMMAND_TIMEOUT_MS = 60_000;
const MAX_BODY = 20_000;

export async function readIssue(url: string, signal?: AbortSignal): Promise<LinkedIssue> {
  const { repo, number } = parseLink(url);
  const issue = JSON.parse((await gh(`repos/${repo}/issues/${number}`, signal))!) as {
    title: string;
    body: string | null;
    state: 'open' | 'closed';
    state_reason: string | null;
    closed_at: string | null;
    pull_request?: { merged_at: string | null };
  };
  const mergedAt = issue.pull_request?.merged_at ?? null;
  return {
    kind: issue.pull_request === undefined ? 'issue' : 'pull_request',
    state: issue.state,
    stateReason: issue.state_reason,
    merged: mergedAt !== null,
    title: issue.title,
    body: (issue.body ?? '').slice(0, MAX_BODY),
    fixedAt: mergedAt ?? issue.closed_at,
  };
}

export async function readSource(note: Note, signal?: AbortSignal): Promise<Source> {
  const { sha: commit } = JSON.parse((await gh(`repos/${note.repo}/commits/HEAD`, signal))!) as { sha: string };
  const readFile = (path: string, optional = false) =>
    gh(`repos/${note.repo}/contents/${path.split('/').map(encodeURIComponent).join('/')}?ref=${commit}`, signal, {
      raw: true,
      optional,
    });

  const text = (await readFile(note.path))!;
  const manifests: Manifest[] = [];
  for (let dir = dirname(note.path); ; dir = dirname(dir)) {
    const path = dir === '.' ? 'package.json' : `${dir}/package.json`;
    const json = await readFile(path, true);
    if (json !== null) {
      const { dependencies, devDependencies } = JSON.parse(json) as Record<string, Record<string, string> | undefined>;
      manifests.push({ path, wanted: { ...devDependencies, ...dependencies } });
    }
    if (dir === '.') break;
  }
  return { commit, text, manifests };
}

/** The version the project uses, from the nearest package.json that names the package. Only an exact one counts. */
export function readCurrentVersion(manifests: readonly Manifest[], packageName: string): CurrentVersion {
  const manifest = manifests.find(({ wanted }) => Object.hasOwn(wanted, packageName));
  if (manifest === undefined) return { problem: `no package.json above the file asks for ${packageName}` };
  const version = manifest.wanted[packageName]!;
  if (!isExactStable(version)) {
    return { problem: `${manifest.path} asks for ${packageName} "${version}", which is not an exact stable version` };
  }
  return { version };
}

/** Publish dates of the versions that can still be installed. npm keeps the dates of unpublished ones too. */
export async function readPublishDates(packageName: string, signal?: AbortSignal): Promise<Record<string, string>> {
  assertPackageName(packageName);
  const home = await mkdtemp(join(tmpdir(), 'castoff-npm-'));
  try {
    const args = ['view', packageName, 'time', 'versions', '--json'];
    const options = { cwd: home, env: npmEnv(home), timeoutMs: COMMAND_TIMEOUT_MS, signal, maxOutput: Infinity };
    const result = await run('npm', args, options);
    if (result.exitCode !== 0) throw commandError(`npm view ${packageName}`, result.output);
    // With a single version, npm prints a string instead of a list.
    const { time, versions } = JSON.parse(result.stdout) as { time: Record<string, string>; versions: string | string[] };
    const installable = new Set([versions].flat());
    return Object.fromEntries(Object.entries(time).filter(([version]) => installable.has(version)));
  } finally {
    await rm(home, { recursive: true, force: true });
  }
}

/** Reads from the GitHub API. Null only when `optional` is set and there is nothing at that path. */
async function gh(
  path: string,
  signal: AbortSignal | undefined,
  { raw = false, optional = false } = {},
): Promise<string | null> {
  const args = ['api', path, ...(raw ? ['--header', 'Accept: application/vnd.github.raw+json'] : [])];
  // gh is trusted with our environment: its login can be there.
  const env = Object.fromEntries(Object.entries(process.env).filter((entry): entry is [string, string] => entry[1] !== undefined));
  const options = { cwd: tmpdir(), env, timeoutMs: COMMAND_TIMEOUT_MS, signal, maxOutput: Infinity };
  const result = await run('gh', args, options);
  if (result.exitCode === 0) return result.stdout;
  if (optional && result.stderr.includes('HTTP 404')) return null;
  throw commandError(`gh api ${path}`, result.timedOut ? 'timed out' : result.stderr);
}
