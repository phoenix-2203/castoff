import { tmpdir } from 'node:os';
import { run } from './process.ts';
import type { RunOptions, RunResult } from './process.ts';
import { commandError, WaitError } from './waiting.ts';

export interface GitHubOptions {
  signal?: AbortSignal | undefined;
  /** Asks for a file as it is, instead of JSON. */
  raw?: boolean;
  /** Returns null instead of failing when there is nothing at that path. */
  optional?: boolean;
  /** Sends this JSON with POST, or with the given method. */
  body?: unknown;
  method?: 'POST' | 'PATCH' | 'PUT';
}

const COMMAND_TIMEOUT_MS = 60_000;

/** Calls the GitHub API with `gh`. Null only when `optional` is set and there is nothing at that path. */
export async function gh(path: string, options: GitHubOptions = {}): Promise<string | null> {
  const { signal, raw = false, optional = false, body, method = 'POST' } = options;
  const args = ['api', path];
  if (raw) args.push('--header', 'Accept: application/vnd.github.raw+json');
  if (body !== undefined) args.push('--method', method, '--input', '-');
  const result = await runGh(args, signal, body);
  if (result.exitCode === 0) return result.stdout;
  if (optional && result.stderr.includes('HTTP 404')) return null;
  throw commandError(`gh api ${path}`, result.timedOut ? 'timed out' : result.stderr);
}

/** Gets something that is not text. Null when it is larger than `maxBytes`, and no more than that is kept. */
export async function ghBytes(path: string, maxBytes: number, signal?: AbortSignal): Promise<Buffer | null> {
  const result = await runGh(['api', path], signal, undefined, { maxOutput: maxBytes + 1, encoding: 'latin1' });
  if (result.exitCode !== 0) throw commandError(`gh api ${path}`, result.timedOut ? 'timed out' : result.stderr);
  return result.stdout.length > maxBytes ? null : Buffer.from(result.stdout, 'latin1');
}

function runGh(
  args: readonly string[],
  signal: AbortSignal | undefined,
  body?: unknown,
  output: Pick<RunOptions, 'maxOutput' | 'encoding'> = {},
): Promise<RunResult> {
  return run('gh', args, {
    cwd: tmpdir(),
    env: ourEnv(),
    timeoutMs: COMMAND_TIMEOUT_MS,
    signal,
    maxOutput: Infinity,
    ...output,
    ...(body === undefined ? {} : { stdin: JSON.stringify(body) }),
  });
}

/** Asks for many things in one call. A part that does not exist is null, and does not fail the rest. */
export async function ghGraphql<T>(query: string, signal?: AbortSignal): Promise<Record<string, T | null>> {
  const result = await runGh(['api', 'graphql', '--input', '-'], signal, { query });
  // gh fails when any part is missing, and prints the whole answer all the same.
  const answer = result.stdout.startsWith('{') ? (JSON.parse(result.stdout) as { data?: Record<string, T | null> | null }) : {};
  if (answer.data) return answer.data;
  throw commandError('gh api graphql', result.timedOut ? 'timed out' : result.output);
}

export interface CodeHit {
  path: string;
  repository: { nameWithOwner: string; isFork: boolean };
  /** The pieces of the file that matched. */
  textMatches: { fragment: string }[];
}

/** GitHub allows 10 code searches a minute. */
const SEARCH_WAIT_MS = 65_000;

/**
 * Finds files with `gh search code`, which quotes a term with spaces by itself. Null when GitHub cannot answer this
 * query at all, which happens when its words are too common.
 */
export async function ghSearchCode(terms: readonly string[], language: string, signal?: AbortSignal): Promise<CodeHit[] | null> {
  const fields = 'path,repository,textMatches';
  const result = await runGh(['search', 'code', ...terms, '--language', language, '--limit', '100', '--json', fields], signal);
  if (result.exitCode === 0) return JSON.parse(result.stdout) as CodeHit[];
  if (result.stderr.includes('too many shards failed')) return null;
  const error = commandError('gh search code', result.timedOut ? 'timed out' : result.stderr);
  if (error instanceof WaitError && error.reason === 'usage or rate limit') throw new WaitError(error.reason, 'gh search code', SEARCH_WAIT_MS);
  throw error;
}

/** The same, for an answer that is JSON. */
export async function ghJson<T>(path: string, options: GitHubOptions & { optional: true }): Promise<T | null>;
export async function ghJson<T>(path: string, options?: GitHubOptions): Promise<T>;
export async function ghJson<T>(path: string, options: GitHubOptions = {}): Promise<T | null> {
  const text = await gh(path, options);
  return text === null ? null : (JSON.parse(text) as T);
}

/** gh is trusted with our environment: its login can be there. */
function ourEnv(): Record<string, string> {
  return Object.fromEntries(Object.entries(process.env).filter((entry): entry is [string, string] => entry[1] !== undefined));
}
