import { setTimeout as sleep } from 'node:timers/promises';
import { ghJson } from './github.ts';
import { OWN_REPO } from './own-repo.ts';
import { TRY_JOB } from './try-report.ts';
import { WaitError } from './waiting.ts';

/**
 * `failed`: SonarQube failed it. `blocked`: SonarQube passed it, but another GitHub check did not.
 * `missing`: there is no complete result for this commit in time. That is never a pass.
 */
export type GateStatus = 'passed' | 'failed' | 'blocked' | 'missing';

export interface GateResult {
  status: GateStatus;
  /** What SonarQube found, or which checks did not succeed. */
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
/** GitHub Actions, which runs our own typecheck and tests. */
const ACTIONS_APP_ID = 15368;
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
 * The result for exactly this commit, or null while it is not complete. It passes only when all agree:
 * SonarQube's record of the pull request, its check on the commit in GitHub, and every other check there.
 */
export async function readGate(pull: number, commit: string, signal?: AbortSignal): Promise<GateResult | null> {
  const { pullRequests } = await sonar<{
    pullRequests: { key: string; commit?: { sha?: string }; status?: { qualityGateStatus?: string } }[];
  }>('project_pull_requests/list', { project: PROJECT }, signal);
  const record = pullRequests.find(({ key }) => key === String(pull));
  if (record?.commit?.sha !== commit) return null;

  const { check_runs: allChecks } = await ghJson<{
    check_runs: { app: { id: number }; name: string; status: string; conclusion: string | null; head_sha: string }[];
  }>(`repos/${OWN_REPO}/commits/${commit}/check-runs?per_page=100`, { signal });
  // A job that tries a patch runs on a commit of ours, but says nothing about that commit. It never counts, for or against.
  const checks = allChecks.filter(({ head_sha: sha, app, name }) => sha === commit && !(app.id === ACTIONS_APP_ID && name === TRY_JOB));
  const sonarCheck = checks.find(({ app }) => app.id === SONAR_APP_ID);
  if (sonarCheck?.status !== 'completed') return null;

  const gate = record.status?.qualityGateStatus;
  if (gate === 'ERROR' || sonarCheck.conclusion === 'failure') {
    return { status: 'failed', problems: await readProblems(pull, signal) };
  }
  if (gate !== 'OK' || sonarCheck.conclusion !== 'success') return null;

  if (!checks.some(({ app }) => app.id === ACTIONS_APP_ID)) return null;
  if (checks.some(({ status }) => status !== 'completed')) return null;
  const bad = checks.filter(({ conclusion }) => conclusion !== 'success');
  if (bad.length === 0) return { status: 'passed', problems: [] };
  return { status: 'blocked', problems: bad.map(({ name, conclusion }) => `the GitHub check "${name}" ended as ${conclusion}`) };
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
