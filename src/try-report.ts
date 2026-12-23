import { isNoteId, isRepoName } from './notes.ts';

// What a job on GitHub is told, and what it says back. Both sides use this file: the job writes the report, and
// castoff reads it as data from strangers. The job has no packages, so nothing here may need one.

/** The name of the job in the workflow file, which GitHub also gives to its check on a commit. */
export const TRY_JOB = 'try-patch';
export const TRY_WORKFLOW = 'try-patch.yml';
/** The artifact, and the one file in it. */
export const TRY_ARTIFACT = 'try-result';
export const TRY_FILE = 'result.json';
export const MAX_REPORT_BYTES = 100_000;

export interface TryInputs {
  /** Ours, so that a job can be found again. */
  key: string;
  /** `owner/name` of the project. */
  repo: string;
  /** The commit of the project. */
  commit: string;
  note: string;
  /** The commit of our own repo that has the patch. */
  ours: string;
}

const CHECK_KINDS = ['tests', 'lint', 'types'] as const;
const CHECK_STATUSES = ['passed', 'failed', 'not_run', 'undecided'] as const;

export interface TestCounts {
  passed: number;
  failed: number;
  skipped: number;
}

export interface CheckReport {
  kind: (typeof CHECK_KINDS)[number];
  /** What ran, in words. */
  what: string;
  /** `not_run`: it says nothing about the patch. `undecided`: the results differ, and it could not be run once more. */
  status: (typeof CHECK_STATUSES)[number];
  /** Why it was not run or is undecided, or what else there is to know. */
  why: string | null;
  /** The first problems that are new with the patch. */
  problems: string[];
  problemCount: number;
  /** How many tests ran on each side. Null when that is not known, and for the other kinds. */
  counts: { before: TestCounts; after: TestCounts } | null;
}

/** The JSON file that a job leaves. */
export interface TryReport extends TryInputs {
  /** Why nothing could be tried, such as a failed install. */
  problem: string | null;
  node: string | null;
  /** The package manager and its version. */
  installedWith: string | null;
  checks: CheckReport[];
}

/** In the order they are counted and shown. */
export const TRY_RESULTS = ['passed', 'failed', 'could_not_try'] as const;
export type TryResult = (typeof TRY_RESULTS)[number];

export const MAX_PROBLEMS = 10;
const MAX_TEXT = 600;
const HASH = /^[0-9a-f]{40}$/;
const KEY = /^[0-9a-f]{16}$/;

/** Refuses anything that is not exactly what it should be. After this, no input can mean something else to a program. */
export function checkInputs({ key, repo, commit, note, ours }: Partial<Record<keyof TryInputs, unknown>>): TryInputs {
  const check = (name: string, value: unknown, isGood: (text: string) => boolean): string => {
    if (typeof value !== 'string' || !isGood(value)) throw new Error(`the input "${name}" is not what it should be`);
    return value;
  };
  return {
    key: check('key', key, (text) => KEY.test(text)),
    repo: check('repo', repo, isRepoName),
    commit: check('commit', commit, (text) => HASH.test(text)),
    note: check('note', note, isNoteId),
    ours: check('ours', ours, (text) => HASH.test(text)),
  };
}

/** One line that shows as it is: without control characters, and without the ones that change the direction of text. */
export function cleanText(text: string): string {
  return text.replace(/[\p{Cc}\p{Cf}\s]+/gu, ' ').trim().slice(0, MAX_TEXT);
}

/** Checks the report of a job. The code of strangers ran beside it, so nothing in it is taken on trust. */
export function parseReport(text: string, inputs: TryInputs): TryReport {
  const bad = (what: string) => new Error(`the result of the job is not what it should be (${what})`);
  let value: Record<string, unknown>;
  try {
    value = Object(JSON.parse(text)) as Record<string, unknown>;
  } catch {
    throw bad('not JSON');
  }
  const readText = (field: unknown, name: string): string => {
    if (typeof field !== 'string') throw bad(name);
    return cleanText(field);
  };
  const readOptional = (field: unknown, name: string) => (field === null ? null : readText(field, name));
  const readCount = (field: unknown, name: string): number => {
    if (!Number.isSafeInteger(field) || (field as number) < 0) throw bad(name);
    return field as number;
  };
  const readCounts = (field: unknown): TestCounts => {
    const { passed, failed, skipped } = Object(field) as Record<string, unknown>;
    return { passed: readCount(passed, 'passed'), failed: readCount(failed, 'failed'), skipped: readCount(skipped, 'skipped') };
  };
  const readCheck = (field: unknown): CheckReport => {
    const { kind, what, status, why, problems, problemCount, counts } = Object(field) as Record<string, unknown>;
    const knownKind = CHECK_KINDS.find((one) => one === kind);
    const knownStatus = CHECK_STATUSES.find((one) => one === status);
    if (knownKind === undefined || knownStatus === undefined) throw bad('kind or status of a check');
    if (!Array.isArray(problems) || problems.length > MAX_PROBLEMS) throw bad('problems');
    const { before, after } = Object(counts) as Record<string, unknown>;
    const check: CheckReport = {
      kind: knownKind,
      what: readText(what, 'what'),
      status: knownStatus,
      why: readOptional(why, 'why'),
      problems: problems.map((problem) => readText(problem, 'problem')),
      problemCount: readCount(problemCount, 'problemCount'),
      counts: counts === null ? null : { before: readCounts(before), after: readCounts(after) },
    };
    if (knownStatus === 'failed' && check.problems.length === 0) throw bad('a failed check without a problem');
    if (knownStatus === 'passed' && check.counts !== null && check.counts.after.passed === 0) throw bad('passed without a test');
    return check;
  };

  for (const [name, wanted] of Object.entries(inputs)) if (value[name] !== wanted) throw bad(`it is about another ${name}`);
  const { problem, node, installedWith, checks } = value;
  if (!Array.isArray(checks) || checks.length > CHECK_KINDS.length) throw bad('checks');
  const read = checks.map(readCheck);
  if (new Set(read.map(({ kind }) => kind)).size !== read.length) throw bad('the same check twice');
  return {
    ...inputs,
    problem: readOptional(problem, 'problem'),
    node: readOptional(node, 'node'),
    installedWith: readOptional(installedWith, 'installedWith'),
    checks: read,
  };
}

/** Code decides from what ran. `reasons` is empty only for `passed`. */
export function decideTry({ problem, checks }: Pick<TryReport, 'problem' | 'checks'>): { result: TryResult; reasons: string[] } {
  const having = (status: CheckReport['status']) => checks.filter((check) => check.status === status);
  if (problem !== null) return { result: 'could_not_try', reasons: [problem] };
  const failed = having('failed');
  if (failed.length > 0) return { result: 'failed', reasons: failed.flatMap(describeProblems) };
  const why = (check: CheckReport) => `${check.what}: ${check.why ?? 'no reason was given'}`;
  const undecided = having('undecided');
  if (undecided.length > 0) return { result: 'could_not_try', reasons: undecided.map(why) };
  if (having('passed').length > 0) return { result: 'passed', reasons: [] };
  return { result: 'could_not_try', reasons: ['no check of the project works before the patch', ...checks.map(why)] };
}

function describeProblems({ what, problems, problemCount }: CheckReport): string[] {
  const more = problemCount - problems.length;
  return [...problems.map((problem) => `${what}: ${problem}`), ...(more > 0 ? [`${what}: and ${more} more`] : [])];
}

/** What ran on both sides, with the numbers when they are known. */
export function describeRan(checks: readonly CheckReport[]): string[] {
  const show = ({ passed, failed, skipped }: TestCounts) => `${passed} passed, ${failed} failed, ${skipped} skipped`;
  return checks
    .filter(({ status }) => status === 'passed' || status === 'failed')
    .map(({ kind, what, why, counts }) => {
      const unknown = kind === 'tests' ? ' (by its exit code alone, so how many tests that were is not known)' : '';
      const numbers = counts === null ? unknown : ` (before: ${show(counts.before)}. With the patch: ${show(counts.after)})`;
      return `${what}${numbers}${why === null ? '' : `, ${why}`}`;
    });
}

/** Whether tests of the project ran with the patch, whatever they said. */
export function ranTests(report: Pick<TryReport, 'problem' | 'checks'> | null): boolean {
  if (report === null || report.problem !== null) return false;
  return report.checks.some(({ kind, status }) => kind === 'tests' && (status === 'passed' || status === 'failed'));
}
