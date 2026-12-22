import { tmpdir } from 'node:os';
import { run } from './process.ts';
import { commandError } from './waiting.ts';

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
  const result = await run('gh', args, {
    cwd: tmpdir(),
    env: ourEnv(),
    timeoutMs: COMMAND_TIMEOUT_MS,
    signal,
    maxOutput: Infinity,
    ...(body === undefined ? {} : { stdin: JSON.stringify(body) }),
  });
  if (result.exitCode === 0) return result.stdout;
  if (optional && result.stderr.includes('HTTP 404')) return null;
  throw commandError(`gh api ${path}`, result.timedOut ? 'timed out' : result.stderr);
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
