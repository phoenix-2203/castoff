import { stripVTControlCharacters } from 'node:util';
import type { TestCounts } from './try-report.ts';

// Reads what the tools of a stranger's project print. The job has no packages, so nothing here may need one.

export interface Problem {
  /** The same for the same problem in two runs. */
  key: string;
  /** For a person. */
  text: string;
}

/** What one run of a check gave. */
export interface Side {
  /** Why this run says nothing about the project as it is. Null when it does. */
  unusable: string | null;
  problems: Problem[];
  /** How many things were looked at: tests that ran, or files. */
  ran: number;
  /** Null when it is not known, or when there are no tests in it. */
  counts: TestCounts | null;
}

const MAX_LINE = 2000;

/** A message without line numbers, times and paths, so that it is the same in two runs. */
export function normalize(text: string): string {
  const words = stripVTControlCharacters(text).slice(0, MAX_LINE).split(/\s+/).filter((word) => word !== '');
  const isNumber = (word: string | undefined) => word !== undefined && /^\d+(?:\.\d+)?[),.:;]?$/.test(word);
  return words
    .map((word, i) => {
      if (word.includes('/') || /\.[cm]?[jt]sx?\b/.test(word)) return '<path>';
      if (/^\(?\d+(?:\.\d+)?(?:ms|s|m)[),.;]?$/.test(word) || /^\[?\d{1,4}[-:]\d\d[-:]\d\d/.test(word)) return '<time>';
      if (isNumber(word) && /^(?:ms|s|seconds?|milliseconds?|minutes?)\b/i.test(words[i + 1] ?? '')) return '<time>';
      if (isNumber(word) && /^(?:lines?|columns?|col)$/i.test(words[i - 1] ?? '')) return '<line>';
      return word.replace(/:\d+(?::\d+)?(?=[),.;:]?$)/, '').replace(/\(\d+,\d+\)/, '');
    })
    .join(' ');
}

/** The problems that the second run has and the first one does not. One that is there more often counts that often. */
export function findNew(before: readonly Problem[], after: readonly Problem[]): Problem[] {
  const left = new Map<string, number>();
  for (const { key } of before) left.set(key, (left.get(key) ?? 0) + 1);
  return after.filter(({ key }) => {
    const known = left.get(key) ?? 0;
    left.set(key, known - 1);
    return known <= 0;
  });
}

/** The ones that are in both lists. */
export function findInBoth(first: readonly Problem[], second: readonly Problem[]): Problem[] {
  const onlyFirst = new Set(findNew(second, first));
  return first.filter((problem) => !onlyFirst.has(problem));
}

/** The end of what a command said, where the reason usually is. */
export function lastWords({ stdout, stderr }: { stdout: string; stderr: string }): string {
  const lines = stripVTControlCharacters(`${stdout}\n${stderr}`).split('\n').map((line) => line.trim());
  return lines.filter((line) => line !== '').slice(-6).join(' ').slice(-500);
}

const isFailure = (status: unknown) => status === 'failed';
const isSkip = (status: unknown) => ['pending', 'skipped', 'todo', 'disabled'].includes(String(status));

/** The JSON of Jest, which Vitest writes too. Null when it is something else. */
export function readJest(text: string, dir: string): Side | null {
  const files = (parse(text) as { testResults?: unknown } | null)?.testResults;
  if (!Array.isArray(files)) return null;
  const counts = { passed: 0, failed: 0, skipped: 0 };
  const problems: Problem[] = [];
  for (const { name, status, message, assertionResults = [] } of files as JestFile[]) {
    const file = String(name).replace(`${dir}/`, '');
    for (const test of assertionResults) {
      if (test.status === 'passed') counts.passed++;
      if (isSkip(test.status)) counts.skipped++;
      if (!isFailure(test.status)) continue;
      counts.failed++;
      problems.push({ key: `${file} > ${test.fullName}`, text: `${file}: "${test.fullName}" fails: ${firstLine(test.failureMessages?.[0])}` });
    }
    const isBroken = isFailure(status) && !assertionResults.some((test) => isFailure(test.status));
    if (isBroken) problems.push({ key: `${file} as a whole`, text: `${file} fails as a whole: ${firstLine(message)}` });
  }
  return testSide(counts, problems);
}

interface JestFile {
  name: string;
  status: string;
  message?: string;
  assertionResults?: { status: string; fullName: string; failureMessages?: string[] }[];
}

/** Mocha prints its JSON after anything the tests print. */
export function readMocha(stdout: string): Side | null {
  const start = stdout.search(/^\{\s*"stats":/m);
  const found = start === -1 ? null : (parse(stdout.slice(start, stdout.lastIndexOf('}') + 1)) as MochaResult | null);
  if (!Array.isArray(found?.failures) || !Array.isArray(found.passes) || !Array.isArray(found.pending)) return null;
  const { passes, failures, pending } = found;
  const problems = failures.map(({ fullTitle, err }) => ({ key: fullTitle, text: `"${fullTitle}" fails: ${firstLine(err?.message)}` }));
  return testSide({ passed: passes.length, failed: failures.length, skipped: pending.length }, problems);
}

interface MochaResult {
  passes: unknown[];
  pending: unknown[];
  failures: { fullTitle: string; err?: { message?: string } }[];
}

/** The Test Anything Protocol, as AVA prints it. */
export function readTap(stdout: string): Side | null {
  const counts = { passed: 0, failed: 0, skipped: 0 };
  const problems: Problem[] = [];
  for (const line of stripVTControlCharacters(stdout).split('\n')) {
    if (!/^(?:not )?ok \d/.test(line)) continue;
    // The name comes after the number, as in `ok 1 - the name`.
    const name = line.replace(/^(?:not )?ok \d+ ?/, '').replace(/^- /, '');
    if (/# (?:SKIP|TODO)/i.test(name)) counts.skipped++;
    else if (line.startsWith('ok')) counts.passed++;
    else {
      counts.failed++;
      problems.push({ key: name, text: `"${name}" fails` });
    }
  }
  return counts.passed + counts.failed + counts.skipped === 0 ? null : testSide(counts, problems);
}

function testSide(counts: TestCounts, problems: Problem[]): Side {
  const isDead = counts.passed === 0 && problems.length > 0;
  return { unusable: isDead ? `no test passes before the patch: ${problems[0]!.text}` : null, problems, ran: counts.passed + counts.failed, counts };
}

/** Only errors count, as they do for ESLint's own exit code. */
export function readEslint(text: string): Side | null {
  const files = parse(text) as { messages?: EslintMessage[] }[] | null;
  if (!Array.isArray(files) || !files.every(({ messages }) => Array.isArray(messages))) return null;
  const messages = files.flatMap((file) => file.messages!);
  const isIgnored = files.length === 0 || messages.some(({ message }) => /^File ignored/.test(message));
  const problems = messages
    .filter(({ severity }) => severity === 2)
    .map(({ ruleId, message, line }) => {
      const rule = ruleId ?? 'error';
      return { key: `${rule} ${normalize(message)}`, text: `${rule}: ${message} (line ${line ?? '?'})` };
    });
  return { unusable: isIgnored ? 'ESLint ignores the file' : null, problems, ran: isIgnored ? 0 : 1, counts: null };
}

interface EslintMessage {
  ruleId: string | null;
  severity: number;
  message: string;
  line?: number;
}

/** Reads `tsc --pretty false --listFiles`. `file` is the full path of the changed file. */
export function readTsc(stdout: string, dir: string, file: string): Side {
  const lines = stdout.split('\n').map((line) => line.trimEnd());
  const problems: Problem[] = [];
  const general: string[] = [];
  for (const line of lines) {
    const [, place, code, message = ''] = /^(\S.*\(\d+,\d+\): )?error (TS\d+): (.*)$/.exec(line) ?? [];
    if (code === undefined) continue;
    if (place === undefined) general.push(line);
    problems.push({ key: `${code} ${normalize(message)}`, text: line.replace(`${dir}/`, '') });
  }
  const unusable = lines.includes(file) ? (general[0] ?? null) : 'it does not cover the changed file';
  return { unusable, problems, ran: 1, counts: null };
}

function firstLine(text: string | undefined): string {
  const lines = stripVTControlCharacters(text ?? '').split('\n').map((line) => line.trim());
  return (lines.find((line) => line !== '') ?? 'no message').slice(0, 400);
}

function parse(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}
