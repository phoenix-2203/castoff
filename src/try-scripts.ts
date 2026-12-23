// Finds out from the scripts in package.json how a project runs its tests. The job has no packages, so nothing here may
// need one.

export interface Package {
  /** Its folder, from the root of the project. */
  dir: string;
  scripts: Record<string, string>;
}

export const RUNNERS = ['jest', 'vitest', 'mocha', 'ava'] as const;
export type Runner = (typeof RUNNERS)[number];

export interface TestCommand {
  runner: Runner;
  /** The program to look for, and its first words. Those of `react-scripts test` are not the runner's own. */
  tool: string[];
  args: string[];
  env: Record<string, string>;
  dir: string;
}

/** Programs that run Jest under their own name. */
const JEST_WRAPPERS = new Set(['react-scripts', 'craco', 'react-app-rewired']);
/** What can stand before the program that a script is about. */
const BEFORE = new Set(['cross-env', 'npx', 'nyc', 'c8', 'node', 'exec', 'yarn', 'pnpm', 'npm', 'run', '--']);
const MANAGERS = new Set(['npm', 'pnpm', 'yarn']);
const MAX_DEPTH = 5;

/** Every different way the scripts name to run the tests, the nearest package first. */
export function findTestCommands(packages: readonly Package[]): TestCommand[] {
  const found = packages.flatMap((one) => {
    const names = Object.keys(one.scripts).filter((name) => /test|unit|jest|mocha/i.test(name) && !/e2e|browser|regress|bench|watch|update/i.test(name));
    names.sort((a, b) => rank(a) - rank(b));
    return names.flatMap((name) => resolve({ packages, from: one, name, extra: [], env: {}, depth: 0 }) ?? []);
  });
  const isFirst = (command: TestCommand, i: number) => found.findIndex((one) => JSON.stringify(one) === JSON.stringify(command)) === i;
  return found.filter((command, i) => isFirst(command, i));
}

function rank(name: string): number {
  if (name === 'test') return 0;
  return /unit|node/i.test(name) ? 1 : 2;
}

interface ScriptCall {
  packages: readonly Package[];
  from: Package;
  name: string;
  /** What the caller adds to the end. */
  extra: string[];
  env: Record<string, string>;
  depth: number;
}

/** Follows a script to the test runner it ends in. Null when it is something that we do not know. */
function resolve(call: ScriptCall): TestCommand | null {
  const text = call.from.scripts[call.name];
  if (text === undefined || call.depth > MAX_DEPTH) return null;
  const parts = text.split(/&&|\|\||;/);
  for (const [i, part] of parts.entries()) {
    // What a caller adds goes to the last command of a script.
    const extra = i === parts.length - 1 ? call.extra : [];
    const command = resolveWords([...splitWords(part), ...extra], call);
    if (command !== null) return command;
  }
  return null;
}

function resolveWords(words: readonly string[], call: ScriptCall): TestCommand | null {
  const env = { ...call.env };
  for (const [i, word] of words.entries()) {
    const variable = /^([A-Za-z_]\w*)=(.*)$/.exec(word);
    if (variable !== null) env[variable[1]!] = variable[2]!;
    const isProgram = variable === null && !word.startsWith('-') && !BEFORE.has(word);
    if (!isProgram) continue;
    const rest = words.slice(i + 1);
    const name = word.split('/').at(-1)!.replace(/\.[cm]?js$/, '');
    const isScript = MANAGERS.has(words.slice(0, i).findLast((one) => BEFORE.has(one) && one !== 'run' && one !== 'exec' && one !== '--') ?? '');
    const isAtRoot = words.slice(0, i).some((one) => one === '--workspace-root' || one === '-w');
    const from = isAtRoot ? call.packages.at(-1)! : call.from;
    if (isScript && Object.hasOwn(from.scripts, word)) {
      const extra = rest.filter((one, at) => one !== '--' || at > 0);
      return resolve({ ...call, from, name: word, extra, env, depth: call.depth + 1 });
    }
    if (words.slice(0, i).includes('--experimental-vm-modules')) env['NODE_OPTIONS'] = '--experimental-vm-modules';
    const runner = RUNNERS.find((one) => one === name);
    if (runner !== undefined) return { runner, tool: [runner], args: rest, env, dir: from.dir };
    if (JEST_WRAPPERS.has(name) && rest[0] === 'test') return { runner: 'jest', tool: [name, 'test'], args: rest.slice(1), env, dir: from.dir };
    return null;
  }
  return null;
}

/** Splits at spaces outside of quotes, and takes the quotes off. */
function splitWords(text: string): string[] {
  return (text.replaceAll(String.raw`\"`, '"').match(/(?:"[^"]*"|'[^']*'|[^\s"'])+/g) ?? []).map((word) => word.replace(/["']/g, ''));
}

/** Options that are followed by a value, for each runner. */
const VALUED: Record<Runner, readonly string[]> = {
  jest: ['--config', '-c', '--env', '--testEnvironment', '--rootDir', '--roots', '--projects', '--selectProjects', '--testPathPattern', '--testPathPatterns', '--testNamePattern', '-t', '--maxWorkers', '--testTimeout', '--preset', '--setupFiles', '--testMatch'],
  vitest: ['--config', '-c', '--root', '-r', '--dir', '--project', '--environment', '--pool', '--mode', '--testNamePattern', '-t', '--testTimeout', '--maxWorkers'],
  mocha: ['--config', '--require', '-r', '--import', '--loader', '--ui', '-u', '--extension', '--timeout', '-t', '--file', '--ignore', '--exclude', '--grep', '-g', '--package', '--opts', '--node-option', '-n', '--jobs', '-j', '--retries'],
  ava: ['--config', '--match', '-m', '--concurrency', '-c', '--timeout', '-T', '--node-arguments'],
};
/** How the results are shown, when to stop, and what would write or watch. We say that ourselves. */
const NOT_OURS = /^(?:--?(?:watch\w*|coverage[\w.]*|collectCoverage\w*|reporters?|reporter-options?|reporterOptions?|update\w*|bail|verbose|silent|passWithNoTests|json|outputFile|open|onlyChanged|changed\w*|ci|exit|parallel|forceExit|tap)|-[wRbo])(?:=|$)/;
const TAKES_VALUE = new Set(['--reporter', '--reporters', '--reporter-option', '--reporter-options', '-R', '--outputFile', '--coverageReporters', '--coverageDirectory']);

/** The project's own options, apart from those, and the files or patterns that it names. */
export function splitArgs(runner: Runner, args: readonly string[]): { options: string[]; files: string[] } {
  const options: string[] = [];
  const files: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]!;
    if (runner !== 'mocha' && arg === '-u') continue;
    if (NOT_OURS.test(arg)) {
      if (TAKES_VALUE.has(arg) || /^\d+%?$/.test(args[i + 1] ?? '')) i++;
    } else if (VALUED[runner].includes(arg) && args[i + 1] !== undefined) {
      options.push(arg, args[++i]!);
    } else if (arg.startsWith('-')) {
      if (arg !== '--') options.push(arg);
    } else if (runner !== 'vitest' || !['run', 'watch', 'dev', 'related'].includes(arg)) {
      files.push(arg);
    }
  }
  return { options, files };
}

/** Whether the file is itself a test, by the names that the runners look for. */
export function isTestFile(path: string): boolean {
  const name = path.split('/').at(-1)!;
  if (/[._-](?:test|spec)\.[cm]?[jt]sx?$/.test(name)) return true;
  return path.includes('__tests__/') && /\.[cm]?[jt]sx?$/.test(name) && !/setup|helper|util|mock|fixture|config/i.test(name);
}

/** A script that only says that there are no tests. */
export function isPlaceholder(script: string): boolean {
  return /^\s*(?:echo\b|true\b|exit\b|:)/.test(script);
}
