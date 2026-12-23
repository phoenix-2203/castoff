import { chmodSync, mkdirSync, writeFileSync } from 'node:fs';
import { delimiter, dirname, join } from 'node:path';
import { installFakes } from './fakes.ts';
import { commitAll, makePatch, writeFiles } from './review-fakes.ts';

/** A program that a made-up project has installed: a Node ES module. */
export type Tools = Record<string, string>;

export interface JobWorldOptions {
  /** The project's files. `src/a.ts` is the one that the patch changes. */
  files?: Record<string, string>;
  tools?: Tools;
  /** What fake npm does for the install, on top of putting the tools there. */
  install?: string;
}

export const NOTE = 'made-up';
export const REPO = 'o/project';
export const BEFORE = 'export const value = 1;\n// remove later\nworkaround();\n';
export const AFTER = 'export const value = 1;\n';

/** Whether the patch is on, for a fake tool that runs in the root of the project. */
export const IS_PATCHED = `!fs.readFileSync('src/a.ts', 'utf8').includes('workaround')`;

/**
 * Fake Jest. `tests` is an expression that gives name to true or false, and can use `patched` and `run`, which counts
 * from 1 over all its runs.
 */
export function fakeJest(tests: string): string {
  return `import fs from 'node:fs';
    const patched = ${IS_PATCHED};
    const count = process.env.HOME + '/jest-runs';
    fs.appendFileSync(count, 'x');
    const run = fs.readFileSync(count, 'utf8').length;
    fs.appendFileSync(process.env.HOME + '/jest-args', JSON.stringify(process.argv.slice(2)) + '\\n');
    const tests = Object.entries(${tests});
    const assertionResults = tests.map(([fullName, passes]) => ({ fullName, status: passes ? 'passed' : 'failed', failureMessages: passes ? [] : ['Error: expected 1 at /x/y.ts:' + run] }));
    const isOk = tests.every(([, passes]) => passes);
    const output = process.argv.find((arg) => arg.startsWith('--outputFile=')).slice(13);
    fs.writeFileSync(output, JSON.stringify({ testResults: [{ name: process.cwd() + '/src/a.test.ts', status: isOk ? 'passed' : 'failed', message: '', assertionResults }] }));
    process.exit(isOk ? 0 : 1);`;
}

export interface JobWorld {
  path: string;
  /** The commits that go into the inputs of a job. */
  commit: string;
  ours: string;
}

/** A PATH where git has made-up projects in the place of GitHub, and npm installs the tools of the project. */
export function createJobWorld(dir: string, { files = {}, tools = {}, install = '' }: JobWorldOptions = {}): JobWorld {
  const projects = join(dir, 'projects');
  const toolsDir = join(dir, 'tools');
  mkdirSync(toolsDir, { recursive: true });
  writeFileSync(join(toolsDir, 'package.json'), '{"type":"module"}');
  for (const [name, source] of Object.entries(tools)) {
    writeFileSync(join(toolsDir, name), `#!${process.execPath}\n${source}`);
    chmodSync(join(toolsDir, name), 0o755);
  }
  const all = { 'src/a.ts': BEFORE, 'package.json': JSON.stringify({ scripts: { test: 'jest' } }), 'package-lock.json': '{}', ...files };
  writeFiles(join(projects, `${REPO}.git`), all);
  const commit = commitAll(join(projects, `${REPO}.git`));
  const own = join(projects, 'phoenix-2203/castoff.git');
  writeFiles(own, { [`probes/${NOTE}/removal.patch`]: makePatch(join(dir, 'patch'), 'src/a.ts', BEFORE, AFTER) });

  const git = `import { spawnSync } from 'node:child_process';
    const local = process.argv.slice(2).map((arg) => arg.replace('https://github.com/', ${JSON.stringify(`file://${projects}/`)}));
    const env = { ...process.env, GIT_ALLOW_PROTOCOL: 'file' };
    process.exit(spawnSync('/usr/bin/git', local, { stdio: 'inherit', env }).status ?? 1);`;
  const npm = `import fs from 'node:fs';
    import { spawnSync } from 'node:child_process';
    const [command, ...rest] = process.argv.slice(2);
    fs.appendFileSync(process.env.HOME + '/npm-args', [command, ...rest].join(' ') + '\\n');
    if (command === 'run') {
      const script = JSON.parse(fs.readFileSync('package.json', 'utf8')).scripts[rest.at(-1)];
      process.exit(spawnSync('/bin/sh', ['-c', script], { stdio: 'inherit' }).status ?? 1);
    }
    ${install}
    fs.mkdirSync('node_modules', { recursive: true });
    fs.symlinkSync(${JSON.stringify(toolsDir)}, 'node_modules/.bin');`;
  return { path: installFakes(join(dir, 'bin'), { git, npm }), commit, ours: commitAll(own) };
}

/** Where our own Node and the system's programs are. */
export const PLAIN_PATH = [dirname(process.execPath), '/usr/bin', '/bin'].join(delimiter);
