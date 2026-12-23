import { dirname, join, relative } from 'node:path';
import { foldersUpFrom } from './patch.ts';
import { parseObject } from './try-install.ts';
import type { Machine } from './try-machine.ts';
import { findInBoth, findNew, lastWords, normalize, readEslint, readJest, readMocha, readTap, readTsc } from './try-outputs.ts';
import type { Problem, Side } from './try-outputs.ts';
import { cleanText, MAX_PROBLEMS } from './try-report.ts';
import type { CheckReport } from './try-report.ts';
import { findTestCommands, isPlaceholder, isTestFile, splitArgs } from './try-scripts.ts';
import type { Package, TestCommand } from './try-scripts.ts';

// What a project has to check itself with, and how a patch is compared with the project as it is. The job has no
// packages, so nothing here may need one.

export interface Subject {
  machine: Machine;
  /** The full path of the project. */
  root: string;
  /** The changed file, from there. */
  path: string;
  /** Puts the file in the project as it is, or as the patch makes it. */
  use(side: 'before' | 'after'): Promise<void>;
}

/** One way to do a check. */
interface Way {
  what: string;
  run(): Promise<Side>;
}

/** The ways are tried in this order, until one works before the patch. Without any, `why` says why. */
interface Check {
  kind: CheckReport['kind'];
  ways: Way[];
  why: string;
}

const TESTS_MS = 5 * 60_000;
const LINT_MS = 2 * 60_000;
const TYPES_MS = 4 * 60_000;
const MAX_WAYS = 3;
const NAMES = { tests: 'the tests', lint: 'ESLint', types: 'the type check' };

/** Tests, ESLint and the type check, each before and after the patch. */
export async function runChecks(subject: Subject): Promise<CheckReport[]> {
  const checks = [await findTests(subject), await findLint(subject), await findTypes(subject)];
  const reports: CheckReport[] = [];
  for (const check of checks) reports.push(await runCheck(check, subject));
  return reports;
}

async function runCheck({ kind, ways, why }: Check, subject: Subject): Promise<CheckReport> {
  const report = (what: string, status: CheckReport['status'], more: Partial<CheckReport> = {}): CheckReport => ({
    ...{ kind, what, status, why: null, problems: [], problemCount: 0, counts: null },
    ...more,
  });
  let reason = why;
  for (const way of ways.slice(0, MAX_WAYS)) {
    if (!(await isPutBack(subject, 'before'))) return report(way.what, 'not_run', { why: 'there was no time left' });
    const before = await way.run();
    if (before.unusable === null) return report(way.what, ...(await compare(way, before, subject)));
    reason = cleanText(before.unusable);
  }
  return report(ways[0]?.what ?? NAMES[kind], 'not_run', { why: reason });
}

/** False when the time is up. Any other problem with the file is an error. */
async function isPutBack({ machine, use }: Subject, side: 'before' | 'after'): Promise<boolean> {
  if (machine.timeLeftMs === 0) return false;
  try {
    await use(side);
    return true;
  } catch (error) {
    if (machine.timeLeftMs === 0) return false;
    throw error;
  }
}

/** A difference counts only when it is there again in a second run of both sides. */
async function compare(way: Way, before: Side, subject: Subject): Promise<[CheckReport['status'], Partial<CheckReport>]> {
  const { machine, use } = subject;
  const noTime = 'there was no time left to run it with the patch';
  if (!(await isPutBack(subject, 'after'))) return ['not_run', { why: noTime }];
  const after = await way.run();
  if (machine.timeLeftMs === 0) return ['not_run', { why: noTime }];
  const counts = before.counts !== null && after.counts !== null ? { before: before.counts, after: after.counts } : null;
  const found = findNew(before.problems, after.problems);
  const isEmpty = after.ran === 0 || counts?.after.passed === 0;
  if (found.length === 0) return isEmpty ? ['not_run', { why: 'no test passes with the patch' }] : ['passed', { counts }];

  const second = await runAgain(way, use).catch(() => null);
  if (second === null || machine.timeLeftMs === 0) return ['undecided', { why: 'the results differ, and there was no time left to run it once more' }];
  const again = findInBoth(found, second);
  if (again.length > 0) {
    return ['failed', { counts, problems: again.slice(0, MAX_PROBLEMS).map(({ text }) => cleanText(text)), problemCount: again.length }];
  }
  if (isEmpty) return ['undecided', { why: 'the results differ from run to run' }];
  return ['passed', { counts, why: 'the results differed once, and not in the same way again' }];
}

/** The new problems of a second run of both sides. */
async function runAgain(way: Way, use: Subject['use']): Promise<Problem[]> {
  await use('before');
  const before = await way.run();
  await use('after');
  const after = await way.run();
  return findNew(before.problems, after.problems);
}

/** For a run that did not end as it should, so that there is nothing to read. */
function broken(why: string): Side {
  return { unusable: why, problems: [{ key: 'it did not finish', text: why }], ran: 0, counts: null };
}

/** The project's own program from the nearest node_modules. One that it has not installed is never fetched. */
async function findTool({ machine, root }: Subject, name: string, dir: string): Promise<string[] | null> {
  for (const folder of foldersUpFrom(dir)) {
    const program = join(root, folder, 'node_modules/.bin', name);
    if (await machine.isProgram(program)) return [program];
  }
  // Yarn can keep packages without a node_modules, and then only yarn finds their programs.
  const known = await machine.run(['yarn', 'bin', name], { cwd: join(root, dir), limitMs: 60_000 });
  return known.exitCode === 0 && /^\/.*\.(?:zip|yarn|pnp)/m.test(known.stdout) ? ['yarn', 'run', name] : null;
}

/** Runs a tool that writes its result to a file, which is a new one each time. */
async function runToFile(
  { machine }: Subject,
  command: (output: string) => string[],
  options: { cwd: string; limitMs: number; env?: Record<string, string> },
  read: (text: string) => Side | null,
): Promise<Side> {
  const output = join(machine.home, `output-${process.hrtime.bigint()}.json`);
  const ended = await machine.run(command(output), options);
  if (ended.timedOut) return broken('it took too long');
  const side = readSafely(read, (await machine.read(output)) ?? '');
  return side === null ? broken(`it did not work: ${lastWords(ended)}`) : withExitCode(side, ended);
}

/** The output is made by a stranger's code, and can hold anything. */
function readSafely(read: (text: string) => Side | null, text: string): Side | null {
  try {
    return read(text);
  } catch {
    return null;
  }
}

/** A run can fail without a problem in its result, such as for an error outside of any test. */
function withExitCode(side: Side, ended: { exitCode: number | null; stdout: string; stderr: string }): Side {
  if (ended.exitCode === 0 || side.problems.length > 0) return side;
  const unusable = side.unusable ?? (side.ran === 0 ? `no test ran: ${lastWords(ended)}` : null);
  return { ...side, unusable, problems: [{ key: 'the exit code', text: `it exited ${ended.exitCode ?? 'without a code'}: ${lastWords(ended)}` }] };
}

async function readPackages({ machine, root, path }: Subject): Promise<Package[]> {
  const packages: Package[] = [];
  for (const dir of foldersUpFrom(dirname(path))) {
    const text = await machine.read(join(root, dir, 'package.json'));
    if (text === null) continue;
    const scripts = Object.entries(Object(parseObject(text)['scripts']) as Record<string, unknown>);
    packages.push({ dir, scripts: Object.fromEntries(scripts.filter((entry): entry is [string, string] => typeof entry[1] === 'string')) });
  }
  return packages;
}

async function findTests(subject: Subject): Promise<Check> {
  const packages = await readPackages(subject);
  const ways: Way[] = [];
  for (const command of findTestCommands(packages)) {
    const tool = await findTool(subject, command.tool[0]!, command.dir);
    if (tool !== null) ways.push(testWay(subject, command, [...tool, ...command.tool.slice(1)], packages[0]!.dir));
  }
  const withScript = packages.find(({ scripts }) => scripts['test'] !== undefined && !isPlaceholder(scripts['test']));
  if (ways.length === 0 && withScript !== undefined) ways.push(scriptWay(subject, withScript));
  return { kind: 'tests', ways, why: 'the project has no test script' };
}

function testWay(subject: Subject, { runner, args, env, dir }: TestCommand, tool: string[], packageDir: string): Way {
  const { machine, root, path } = subject;
  const isOneFile = isTestFile(path);
  const { options, files } = splitArgs(runner, args);
  // A script above the package runs more than the package, so it gets the folder of the package to look in.
  const isAbove = relative(dir, packageDir) !== '' && (runner === 'jest' || runner === 'vitest');
  const packageFiles = isAbove ? [`${relative(dir, packageDir)}/`] : files;
  const wanted = isOneFile ? [relative(dir, path)] : packageFiles;
  const isWhole = !isOneFile && !isAbove;
  const place = isWhole ? dir : packageDir;
  const what = `the tests ${isOneFile ? `in ${path}` : `of ${place === '.' ? 'the project' : place}`}, with ${runner}`;
  const settings = { cwd: join(root, dir), limitMs: TESTS_MS, env };

  const fromOutput = async (command: string[], read: (stdout: string) => Side | null): Promise<Side> => {
    const ended = await machine.run(command, settings);
    if (ended.timedOut) return broken('it took too long');
    const side = readSafely(read, ended.stdout);
    return side === null ? broken(`it did not work: ${lastWords(ended)}`) : withExitCode(side, ended);
  };
  const run = async (): Promise<Side> => {
    if (runner === 'mocha') return fromOutput([...tool, ...options, '--reporter', 'json', ...wanted], readMocha);
    if (runner === 'ava') return fromOutput([...tool, ...options, '--tap', ...wanted], readTap);
    const jest = (output: string) => {
      const ours = ['--ci', '--json', `--outputFile=${output}`, '--watchAll=false', '--coverage=false'];
      return [...tool, ...options, ...ours, ...(isOneFile ? ['--runTestsByPath'] : []), ...wanted];
    };
    const vitest = (output: string) => [...tool, 'run', ...options, '--reporter=json', `--outputFile=${output}`, ...wanted];
    return runToFile(subject, runner === 'jest' ? jest : vitest, settings, (text) => readJest(text, root));
  };
  return { what, run };
}

/** For any other way to test. Only the exit code says something then. */
function scriptWay({ machine, root }: Subject, { dir }: Package): Way {
  const run = async (): Promise<Side> => {
    const ended = await machine.run(['npm', 'run', '--silent', 'test'], { cwd: join(root, dir), limitMs: TESTS_MS });
    if (ended.timedOut) return broken('it took too long');
    const output = `${ended.stdout}\n${ended.stderr}`;
    if (/\bno tests?\b/i.test(output)) return { ...broken('there are no tests to run'), problems: [] };
    if (ended.exitCode === 0) return { unusable: null, problems: [], ran: 1, counts: null };
    const lines = output.split('\n').filter((line) => /error|fail|not ok|\u2716|\u2715/i.test(line));
    const problems: Problem[] = [
      { key: 'the exit code', text: `it exited ${ended.exitCode ?? 'without a code'}: ${lastWords(ended)}` },
      ...lines.map((line) => ({ key: normalize(line), text: line })),
    ];
    return { unusable: `it fails before the patch: ${lastWords(ended)}`, problems, ran: 1, counts: null };
  };
  return { what: `the script "test" of ${dir === '.' ? 'the project' : dir}`, run };
}

const ESLINT_CONFIG = ['js', 'mjs', 'cjs', 'ts', 'mts', 'cts'].map((end) => `eslint.config.${end}`);
const OLD_ESLINT_CONFIG = ['', '.js', '.cjs', '.json', '.yaml', '.yml'].map((end) => `.eslintrc${end}`);

async function findLint(subject: Subject): Promise<Check> {
  const { root, path } = subject;
  const none = (why: string): Check => ({ kind: 'lint', ways: [], why });
  const dir = await findLintFolder(subject);
  if (dir === null) return none('the project has no configuration for ESLint');
  const tool = await findTool(subject, 'eslint', dir);
  if (tool === null) return none('the project has not installed ESLint');
  const command = (output: string) => [...tool, '--format', 'json', '--output-file', output, relative(dir, path)];
  const run = () => runToFile(subject, command, { cwd: join(root, dir), limitMs: LINT_MS }, readEslint);
  return { kind: 'lint', ways: [{ what: `ESLint on ${path}`, run }], why: '' };
}

/** Where ESLint has to start: next to its new kind of configuration, or in the package that has the old kind. */
async function findLintFolder({ machine, root, path }: Subject): Promise<string | null> {
  let hasOld = false;
  const folders = foldersUpFrom(dirname(path));
  for (const dir of folders) {
    const hasAny = async (files: readonly string[]) => {
      for (const file of files) if ((await machine.read(join(root, dir, file))) !== null) return true;
      return false;
    };
    if (await hasAny(ESLINT_CONFIG)) return dir;
    const manifest = await machine.read(join(root, dir, 'package.json'));
    hasOld ||= Object.hasOwn(parseObject(manifest), 'eslintConfig') || (await hasAny(OLD_ESLINT_CONFIG));
    if (hasOld && manifest !== null) return dir;
  }
  return null;
}

async function findTypes(subject: Subject): Promise<Check> {
  const { machine, root, path } = subject;
  const none = (why: string): Check => ({ kind: 'types', ways: [], why });
  for (const dir of foldersUpFrom(dirname(path))) {
    const config = await machine.read(join(root, dir, 'tsconfig.json'));
    if (config === null) continue;
    const tool = await findTool(subject, 'tsc', dir);
    if (tool === null) return none('the project has not installed TypeScript');
    const configs = ['tsconfig.json', ...findReferences(config)].map((file) => join(dir, file));
    return { kind: 'types', ways: configs.map((file) => typeWay(subject, tool, dir, file)), why: '' };
  }
  return none('the project has no tsconfig.json');
}

/** A tsconfig.json can leave everything to others. It is not plain JSON, so only this one part is read. */
function findReferences(config: string): string[] {
  const [, references = ''] = /"references"\s*:\s*\[([^\]]*)\]/.exec(config) ?? [];
  const paths = [...references.matchAll(/"path"\s*:\s*"([^"]+)"/g)].map(([, path]) => path!);
  return paths.map((path) => (path.endsWith('.json') ? path : join(path, 'tsconfig.json')));
}

function typeWay({ machine, root, path }: Subject, tool: string[], dir: string, config: string): Way {
  const command = [...tool, '--noEmit', '--pretty', 'false', '--listFiles', '-p', join(root, config)];
  const run = async (): Promise<Side> => {
    const ended = await machine.run(command, { cwd: join(root, dir), limitMs: TYPES_MS });
    if (ended.timedOut) return broken('it took too long');
    const isEnd = ended.exitCode !== null && ended.exitCode <= 2;
    return isEnd ? withExitCode(readTsc(ended.stdout, root, join(root, path)), ended) : broken(`it did not work: ${lastWords(ended)}`);
  };
  return { what: `the type check with ${config}`, run };
}
