import { setTimeout as sleep } from 'node:timers/promises';
import { ghJson } from './github.ts';
import { OWN_REPO } from './own-repo.ts';
import { WaitError } from './waiting.ts';

export type GateStatus = 'passed' | 'failed' | 'missing';

export interface GateResult {
  /** `missing`: SonarQube gave no result for this commit in time. That is never a pass. */
  status: GateStatus;
  /** What SonarQube found, when it failed. */
  problems: string[];
}

export interface GateWait {
  signal?: AbortSignal | undefined;
  pollMs: number;
  /** How long to wait for a result. */
  limitMs: number;
}

const PROJECT = 'phoenix-2203_castoff';
/** The GitHub app that reports SonarQube Cloud's result on a commit. */
const SONAR_APP_ID = 12526;
const REQUEST_TIMEOUT_MS = 30_000;

/** Waits for the result of one commit of a pull request in our own repo. */
export async function waitForGate(pull: number, commit: string, { signal, pollMs, limitMs }: GateWait): Promise<GateResult> {
  const deadline = Date.now() + limitMs;
  for (;;) {
    const result = await readGate(pull, commit, signal);
    if (result !== null) return result;
    if (Date.now() + pollMs > deadline) return { status: 'missing', problems: [] };
    await sleep(pollMs, undefined, signal === undefined ? {} : { signal });
  }
}

/**
 * The result for exactly this commit, or null while there is none. It passes only when both agree:
 * SonarQube's record of the pull request, and its check on the commit in GitHub.
 */
export async function readGate(pull: number, commit: string, signal?: AbortSignal): Promise<GateResult | null> {
  const { pullRequests } = await sonar<{
    pullRequests: { key: string; commit?: { sha?: string }; status?: { qualityGateStatus?: string } }[];
  }>('project_pull_requests/list', { project: PROJECT }, signal);
  const record = pullRequests.find(({ key }) => key === String(pull));
  if (record?.commit?.sha !== commit) return null;

  const { check_runs: checks } = await ghJson<{
    check_runs: { app: { id: number }; status: string; conclusion: string | null; head_sha: string }[];
  }>(`repos/${OWN_REPO}/commits/${commit}/check-runs?per_page=100`, { signal });
  const check = checks.find(({ app, head_sha: sha }) => app.id === SONAR_APP_ID && sha === commit);
  if (check?.status !== 'completed') return null;

  const gate = record.status?.qualityGateStatus;
  if (gate === 'OK' && check.conclusion === 'success') return { status: 'passed', problems: [] };
  if (gate === 'ERROR' || check.conclusion === 'failure') {
    return { status: 'failed', problems: await readProblems(pull, signal) };
  }
  return null;
}

/** Every failed condition, open issue and unreviewed hotspot of a pull request. */
async function readProblems(pull: number, signal: AbortSignal | undefined): Promise<string[]> {
  const pullRequest = String(pull);
  const { projectStatus } = await sonar<{
    projectStatus: { conditions: { status: string; metricKey: string; actualValue: string; errorThreshold: string }[] };
  }>('qualitygates/project_status', { projectKey: PROJECT, pullRequest }, signal);
  const { issues } = await sonar<{ issues: { rule: string; component: string; line?: number; message: string }[] }>(
    'issues/search',
    { componentKeys: PROJECT, pullRequest, resolved: 'false', ps: '100' },
    signal,
  );
  const { hotspots } = await sonar<{ hotspots: { ruleKey?: string; component: string; line?: number; message: string }[] }>(
    'hotspots/search',
    { projectKey: PROJECT, pullRequest, status: 'TO_REVIEW', ps: '100' },
    signal,
  );
  const place = ({ component, line }: { component: string; line?: number }) => `${component.split(':').at(-1)}:${line ?? 1}`;
  return [
    ...projectStatus.conditions
      .filter(({ status }) => status === 'ERROR')
      .map(({ metricKey, actualValue, errorThreshold }) => `${metricKey} is ${actualValue}, the limit is ${errorThreshold}`),
    ...issues.map((issue) => `${place(issue)} ${issue.rule}: ${issue.message}`),
    ...hotspots.map((hotspot) => `${place(hotspot)} security hotspot ${hotspot.ruleKey ?? ''}: ${hotspot.message}`),
  ];
}

/** Reads the public API. The project is public, so no token is needed or sent. */
async function sonar<T>(path: string, query: Record<string, string>, signal: AbortSignal | undefined): Promise<T> {
  const host = process.env['SONAR_HOST_URL'] ?? 'https://sonarcloud.io';
  const timeout = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
  let response: Response;
  try {
    const options = { signal: signal === undefined ? timeout : AbortSignal.any([signal, timeout]) };
    response = await fetch(new URL(`/api/${path}?${new URLSearchParams(query)}`, host), options);
  } catch (error) {
    signal?.throwIfAborted();
    throw new WaitError('no network', `SonarQube ${path}: ${error}`);
  }
  if (response.status === 429) throw new WaitError('usage or rate limit', `SonarQube ${path}`);
  if (response.status >= 500) throw new WaitError('SonarQube is down', `${path} answered ${response.status}`);
  if (!response.ok) throw new Error(`SonarQube ${path} answered ${response.status}`);
  return (await response.json()) as T;
}
