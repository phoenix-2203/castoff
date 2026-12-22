import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { assertPackageName, npmEnv } from './judge.ts';
import { LOCKFILES, readLockedVersion } from './lockfile.ts';
import { parseLink } from './notes.ts';
import type { Note } from './notes.ts';
import { run } from './process.ts';
import type { RunResult } from './process.ts';
import type { IssueFacts } from './verdict.ts';
import { highestStable, isExactStable, isRange } from './versions.ts';
import { commandError } from './waiting.ts';

export type LinkedIssue = Pick<IssueFacts, 'kind' | 'state' | 'stateReason' | 'merged'> & {
  title: string;
  body: string;
  /** When it was closed, or merged for a pull request. Null while it is open. */
  fixedAt: string | null;
};

export interface Manifest {
  path: string;
  /** What `dependencies`, `devDependencies` and `peerDependencies` ask for, in that order. */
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

/** `from` names what the version was read from, for the report. */
export type CurrentVersion = { version: string; from: string } | { problem: string };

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
  const readFile = (path: string, optional = false) => gh(contentsPath(note.repo, path, commit), signal, { raw: true, optional });

  const text = (await readFile(note.path))!;
  const manifests: Manifest[] = [];
  for (const dir of foldersUpFrom(dirname(note.path))) {
    const path = join(dir, 'package.json');
    const json = await readFile(path, true);
    if (json !== null) {
      const { dependencies, devDependencies, peerDependencies } = JSON.parse(json) as Record<string, Record<string, string> | undefined>;
      // A peer range is the widest, so it only counts when the project names the package nowhere else.
      manifests.push({ path, wanted: { ...peerDependencies, ...devDependencies, ...dependencies } });
    }
  }
  return { commit, text, manifests };
}

/**
 * The version the project uses, asked for by the nearest package.json that names the package: an exact version
 * there, else the one in the lockfile, else the highest stable one that the range allows.
 */
export async function readCurrentVersion(
  repo: string,
  { commit, manifests }: Pick<Source, 'commit' | 'manifests'>,
  packageName: string,
  signal?: AbortSignal,
): Promise<CurrentVersion> {
  const manifest = manifests.find(({ wanted }) => Object.hasOwn(wanted, packageName));
  if (manifest === undefined) return { problem: `no package.json above the file asks for ${packageName}` };
  // yarn can write the range as npm:^1.2.3.
  const wanted = manifest.wanted[packageName]!.replace(/^npm:(?=[\d^~<>=*])/, '');
  const asked = `${manifest.path} asks for ${packageName} "${wanted}"`;

  if (isExactStable(wanted)) return { version: wanted, from: manifest.path };
  if (/[:/]/.test(wanted) && !wanted.startsWith('catalog:')) return { problem: `${asked}, which is not a version from npm` };

  const locked = await readLockfile(repo, commit, { manifestDir: dirname(manifest.path), packageName, wanted }, signal);
  if (locked !== null) {
    if (isExactStable(locked.version)) return locked;
    return { problem: `${locked.from} holds ${packageName} ${locked.version}, which is a pre-release` };
  }

  if (!isRange(wanted)) return { problem: `${asked}, and no readable lockfile says which version that is` };
  const version = highestStable(await readVersionsInRange(packageName, wanted, signal));
  if (version === undefined) return { problem: `${asked}, which no stable release matches` };
  return { version, from: `the range ${wanted || '*'} in ${manifest.path}` };
}

/** Looks in the nearest folder that has a lockfile, which is the one that counts for this package.json. */
async function readLockfile(
  repo: string,
  commit: string,
  { manifestDir, packageName, wanted }: { manifestDir: string; packageName: string; wanted: string },
  signal: AbortSignal | undefined,
): Promise<{ version: string; from: string } | null> {
  for (const dir of foldersUpFrom(manifestDir)) {
    const listing = await gh(contentsPath(repo, dir, commit), signal, { optional: true });
    const names = new Set((JSON.parse(listing ?? '[]') as { name: string }[]).map(({ name }) => name));
    const files = LOCKFILES.filter((file) => names.has(file));
    for (const file of files) {
      const from = join(dir, file);
      const text = await gh(contentsPath(repo, from, commit), signal, { raw: true });
      const version = readLockedVersion(file, text!, { dir: relative(dir, manifestDir) || '.', packageName, wanted });
      if (version !== null) return { version, from };
    }
    if (files.length > 0) return null;
  }
  return null;
}

/** The folder, then each one above it, up to the root of the project. */
function foldersUpFrom(dir: string): string[] {
  return dir === '.' ? ['.'] : [dir, ...foldersUpFrom(dirname(dir))];
}

function contentsPath(repo: string, path: string, commit: string): string {
  const encoded = path === '.' ? '' : path.split('/').map(encodeURIComponent).join('/');
  return `repos/${repo}/contents/${encoded}?ref=${commit}`;
}

/** Publish dates of the versions that can still be installed. npm keeps the dates of unpublished ones too. */
export async function readPublishDates(packageName: string, signal?: AbortSignal): Promise<Record<string, string>> {
  assertPackageName(packageName);
  const result = await npmView([packageName, 'time', 'versions'], signal);
  if (result.exitCode !== 0) throw commandError(`npm view ${packageName}`, result.output);
  // With a single version, npm prints a string instead of a list.
  const { time, versions } = JSON.parse(result.stdout) as { time: Record<string, string>; versions: string | string[] };
  const installable = new Set([versions].flat());
  return Object.fromEntries(Object.entries(time).filter(([version]) => installable.has(version)));
}

/** Every published version that a range allows, worked out by npm itself. */
async function readVersionsInRange(packageName: string, range: string, signal: AbortSignal | undefined): Promise<string[]> {
  assertPackageName(packageName);
  // For "any version" npm names only the latest, unless it is asked as a real range.
  const spec = `${packageName}@${/^[\s*xX]*$/.test(range) ? '>=0.0.0' : range}`;
  const result = await npmView([spec, 'version'], signal);
  if (result.exitCode === 0) return [JSON.parse(result.stdout) as string | string[]].flat();
  if (result.output.includes('No match found for version')) return [];
  throw commandError(`npm view ${spec}`, result.output);
}

async function npmView(args: readonly string[], signal: AbortSignal | undefined): Promise<RunResult> {
  const home = await mkdtemp(join(tmpdir(), 'castoff-npm-'));
  try {
    const options = { cwd: home, env: npmEnv(home), timeoutMs: COMMAND_TIMEOUT_MS, signal, maxOutput: Infinity };
    return await run('npm', ['view', ...args, '--json'], options);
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
