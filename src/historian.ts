import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { satisfies } from 'semver';
import { gh, ghJson } from './github.ts';
import { assertPackageName, npmEnv } from './judge.ts';
import { listLockedVersions, LOCKFILES, readLockedVersion } from './lockfile.ts';
import { parseLink } from './notes.ts';
import type { Note } from './notes.ts';
import { run } from './process.ts';
import type { RunResult } from './process.ts';
import type { IssueFacts } from './verdict.ts';
import { highestStable, isExactStable, isRange } from './versions.ts';
import { npmError } from './waiting.ts';

export type LinkedIssue = Pick<IssueFacts, 'kind' | 'state' | 'stateReason' | 'merged'> & {
  title: string;
  body: string;
  openedAt: string;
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
  const issue = await ghJson<{
    title: string;
    body: string | null;
    state: 'open' | 'closed';
    state_reason: string | null;
    created_at: string;
    closed_at: string | null;
    pull_request?: { merged_at: string | null };
  }>(`repos/${repo}/issues/${number}`, { signal });
  const mergedAt = issue.pull_request?.merged_at ?? null;
  return {
    kind: issue.pull_request === undefined ? 'issue' : 'pull_request',
    state: issue.state,
    stateReason: issue.state_reason,
    merged: mergedAt !== null,
    title: issue.title,
    body: (issue.body ?? '').slice(0, MAX_BODY),
    openedAt: issue.created_at,
    fixedAt: mergedAt ?? issue.closed_at,
  };
}

/** At the newest commit of the default branch, or at the given one. */
export async function readSource(note: Pick<Note, 'repo' | 'path'>, signal?: AbortSignal, known: string | null = null): Promise<Source> {
  const commit = known ?? (await ghJson<{ sha: string }>(`repos/${note.repo}/commits/HEAD`, { signal })).sha;
  const readFile = (path: string, optional = false) => gh(contentsPath(note.repo, path, commit), { signal, raw: true, optional });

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
 * there, else the one in the lockfile, else the highest stable one that the range allows. For a package that no
 * package.json names, it is the one in the lockfile when that holds a single version.
 */
export async function readCurrentVersion(
  repo: string,
  { commit, manifests }: Pick<Source, 'commit' | 'manifests'>,
  packageName: string,
  signal?: AbortSignal,
): Promise<CurrentVersion> {
  const manifest = manifests.find(({ wanted }) => Object.hasOwn(wanted, packageName));
  if (manifest === undefined) {
    const nearest = dirname(manifests[0]?.path ?? 'package.json');
    return pickOnlyVersion(await readLockfiles(repo, commit, nearest, signal), packageName);
  }
  // yarn can write the range as npm:^1.2.3.
  const wanted = manifest.wanted[packageName]!.replace(/^npm:(?=[\d^~<>=*])/, '');
  const asked = `${manifest.path} asks for ${packageName} "${wanted}"`;

  if (isExactStable(wanted)) return { version: wanted, from: manifest.path };
  if (/[:/]/.test(wanted) && !wanted.startsWith('catalog:')) return { problem: `${asked}, which is not a version from npm` };

  for (const { file, from, dir, text } of await readLockfiles(repo, commit, dirname(manifest.path), signal)) {
    const version = readLockedVersion(file, text, { dir, packageName, wanted });
    if (version !== null) return stableOrProblem(packageName, version, from);
  }

  if (!isRange(wanted)) return { problem: `${asked}, and no readable lockfile says which version that is` };
  const version = highestStable(await readVersionsInRange(packageName, wanted, signal));
  if (version === undefined) return { problem: `${asked}, which no stable release matches` };
  return { version, from: `the range ${wanted || '*'} in ${manifest.path}` };
}

function stableOrProblem(packageName: string, version: string, from: string): CurrentVersion {
  if (isExactStable(version)) return { version, from };
  return { problem: `${from} holds ${packageName} ${version}, which is a pre-release` };
}

/** With several versions, nothing says which one the code with the note gets. */
function pickOnlyVersion(lockfiles: readonly Lockfile[], packageName: string): CurrentVersion {
  const problem = `no package.json above the file asks for ${packageName}`;
  for (const { file, from, text } of lockfiles) {
    const versions = listLockedVersions(file, text, packageName);
    if (versions.length > 1) return { problem: `${problem}, and ${from} holds several versions: ${versions.join(', ')}` };
    if (versions.length === 1) return stableOrProblem(packageName, versions[0]!, `${from} (the only version there, no package.json asks for it)`);
  }
  return { problem };
}

interface Lockfile {
  /** Its name, which says what kind it is. */
  file: string;
  /** Its path in the project. */
  from: string;
  /** Folder of the package.json, seen from the lockfile. */
  dir: string;
  text: string;
}

/** The lockfiles in the nearest folder that has any, which are the ones that count for this package.json. */
async function readLockfiles(repo: string, commit: string, manifestDir: string, signal: AbortSignal | undefined): Promise<Lockfile[]> {
  for (const folder of foldersUpFrom(manifestDir)) {
    const listing = await ghJson<{ name: string }[]>(contentsPath(repo, folder, commit), { signal, optional: true });
    const names = new Set((listing ?? []).map(({ name }) => name));
    const lockfiles: Lockfile[] = [];
    for (const file of LOCKFILES.filter((name) => names.has(name))) {
      const from = join(folder, file);
      const text = (await gh(contentsPath(repo, from, commit), { signal, raw: true }))!;
      lockfiles.push({ file, from, dir: relative(folder, manifestDir) || '.', text });
    }
    if (lockfiles.length > 0) return lockfiles;
  }
  return [];
}

/** The folder, then each one above it, up to the root of the project. */
export function foldersUpFrom(dir: string): string[] {
  return dir === '.' ? ['.'] : [dir, ...foldersUpFrom(dirname(dir))];
}

export function contentsPath(repo: string, path: string, commit: string): string {
  const encoded = path === '.' ? '' : path.split('/').map(encodeURIComponent).join('/');
  return `repos/${repo}/contents/${encoded}?ref=${commit}`;
}

/** Publish dates of the versions that can still be installed. npm keeps the dates of unpublished ones too. */
export async function readPublishDates(packageName: string, signal?: AbortSignal): Promise<Record<string, string>> {
  assertPackageName(packageName);
  const result = await npmView([packageName, 'time', 'versions'], signal);
  if (result.exitCode !== 0) throw npmError(`npm view ${packageName}`, result.output);
  // With a single version, npm prints a string instead of a list.
  const { time, versions } = JSON.parse(result.stdout) as { time: Record<string, string>; versions: string | string[] };
  const installable = new Set([versions].flat());
  return Object.fromEntries(Object.entries(time).filter(([version]) => installable.has(version)));
}

/** Every published version that a range allows, worked out by npm itself. */
export async function readVersionsInRange(packageName: string, range: string, signal?: AbortSignal): Promise<string[]> {
  assertPackageName(packageName);
  // For "any version" npm names only the latest, unless it is asked as a real range.
  const spec = `${packageName}@${/^[\s*xX]*$/.test(range) ? '>=0.0.0' : range}`;
  const result = await npmView([spec, 'version'], signal);
  if (result.exitCode === 0) return [JSON.parse(result.stdout) as string | string[]].flat();
  if (result.output.includes('No match found for version')) return [];
  throw npmError(`npm view ${spec}`, result.output);
}

/** Where the version of a helper comes from, for the log and the report. */
export const HELPER = 'a helper, not from the project';

/**
 * For an extra package that the project does not name: its highest stable version that runs on our own Node. The project
 * does not use it, so nothing about the project is said with it.
 */
export async function readHelperVersion(packageName: string, signal?: AbortSignal): Promise<CurrentVersion> {
  assertPackageName(packageName);
  const result = await npmView([`${packageName}@>=0.0.0`, 'version', 'engines.node'], signal);
  const problem = `no stable version of ${packageName} on npm runs on our Node ${process.versions.node}`;
  if (result.exitCode !== 0) {
    if (/No match found for version|\bE404\b/.test(result.output)) return { problem };
    throw npmError(`npm view ${packageName}`, result.output);
  }
  // npm gives only the version when no version says which Node it needs, and no list when there is just one.
  const found = [JSON.parse(result.stdout) as HelperVersion | HelperVersion[]].flat();
  const versions = found.map((one) => (typeof one === 'string' ? { version: one } : one));
  const runsHere = versions.filter(({ 'engines.node': node }) => typeof node !== 'string' || satisfies(process.versions.node, node));
  const version = highestStable(runsHere.map((one) => one.version));
  return version === undefined ? { problem } : { version, from: HELPER };
}

type HelperVersion = string | { version: string; 'engines.node'?: unknown };

async function npmView(args: readonly string[], signal: AbortSignal | undefined): Promise<RunResult> {
  const home = await mkdtemp(join(tmpdir(), 'castoff-npm-'));
  try {
    const options = { cwd: home, env: npmEnv(home), timeoutMs: COMMAND_TIMEOUT_MS, signal, maxOutput: Infinity };
    return await run('npm', ['view', ...args, '--json'], options);
  } finally {
    await rm(home, { recursive: true, force: true });
  }
}

