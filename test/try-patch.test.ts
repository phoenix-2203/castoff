import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, test } from 'node:test';
import { setInterval as every } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { installCommand } from '../src/try-install.ts';
import { asUser, Machine } from '../src/try-machine.ts';
import { prepareTry, runTry } from '../src/try-patch.ts';
import { checkInputs, decideTry, parseReport, TRY_ARTIFACT, TRY_FILE, TRY_JOB, TRY_WORKFLOW } from '../src/try-report.ts';
import type { CheckReport, TryReport } from '../src/try-report.ts';
import { createJobWorld, fakeJest, IS_PATCHED, NOTE, PLAIN_PATH, REPO } from './try-fakes.ts';
import type { JobWorldOptions } from './try-fakes.ts';
import { until } from './until.ts';

const realPath = process.env['PATH'];
let temp: string;
let home: string;
beforeEach(() => {
  temp = realpathSync(mkdtempSync(join(tmpdir(), 'castoff-test-')));
  home = join(temp, 'home');
  mkdirSync(home);
});
afterEach(() => {
  process.env['PATH'] = realPath;
  rmSync(temp, { recursive: true, force: true, maxRetries: 5 });
});

const KEY = '0123456789abcdef';
/** Far more than any test needs. Only one test is about it, and that one moves the clock itself. */
const LIMIT_MS = 20 * 60_000;
const machineFor = (path: string) => new Machine({ user: null, home, path, deadline: Date.now() + LIMIT_MS });

const textOf = (name: string) => (existsSync(join(home, name)) ? readFileSync(join(home, name), 'utf8') : '');

/** Both steps of a job, on this machine, with a made-up project. */
async function tryIn(options: JobWorldOptions, { change = {} }: { change?: object } = {}) {
  const { path, commit, ours } = createJobWorld(join(temp, 'world'), options);
  process.env['PATH'] = path;
  const own = join(temp, 'own');
  const inputs = { key: KEY, repo: REPO, commit, note: NOTE, ours, ...change };
  const node = await prepareTry(inputs, { machine: machineFor(path), own });
  await runTry({ machine: machineFor(path), own }, 'v22.18.0');
  const file = join(own, TRY_FILE);
  if (!existsSync(file)) return { node, report: null };
  // As castoff reads it, so that every report here is also of the right form.
  return { node, report: parseReport(readFileSync(file, 'utf8'), inputs) };
}
async function decideIn(...args: Parameters<typeof tryIn>) {
  const { report } = await tryIn(...args);
  return { ...decideTry(report!), report: report!, checks: Object.fromEntries(report!.checks.map((check) => [check.kind, check])) as Record<string, CheckReport> };
}
const lines = (name: string) => readFileSync(join(home, name), 'utf8').trimEnd().split('\n');

describe('the three results', () => {
  test('passed: the tests of the package ran on both sides, and nothing new went wrong', async () => {
    const { result, reasons, report, checks } = await decideIn({ tools: { jest: fakeJest('{ one: true, two: true }') } });
    assert.deepEqual([result, reasons], ['passed', []]);
    const counts = { passed: 2, failed: 0, skipped: 0 };
    assert.deepEqual(checks['tests'], {
      ...{ kind: 'tests', what: 'the tests of the project, with jest', status: 'passed', why: null, problems: [], problemCount: 0 },
      counts: { before: counts, after: counts },
    });
    assert.deepEqual([checks['lint']!.status, checks['lint']!.why], ['not_run', 'the project has no configuration for ESLint']);
    assert.deepEqual([checks['types']!.status, checks['types']!.why], ['not_run', 'the project has no tsconfig.json']);
    assert.deepEqual([report.node, report.installedWith], ['v22.18.0', 'npm']);
    // Without install scripts, and from the lockfile.
    assert.deepEqual(lines('npm-args'), ['ci --ignore-scripts --no-audit --no-fund']);
    assert.equal(lines('jest-args').length, 2);
  });

  test('failed: a test that passes before and fails with the patch, twice', async () => {
    const { result, reasons, checks } = await decideIn({ tools: { jest: fakeJest('{ one: true, two: !patched }') } });
    assert.equal(result, 'failed');
    assert.deepEqual(reasons, ['the tests of the project, with jest: src/a.test.ts: "two" fails: Error: expected 1 at /x/y.ts:2']);
    assert.equal(checks['tests']!.problemCount, 1);
    assert.equal(lines('jest-args').length, 4);
  });

  test('could_not_try: no check works before the patch', async () => {
    const { result, reasons } = await decideIn({ tools: { jest: fakeJest('{ one: false, two: false }') } });
    assert.equal(result, 'could_not_try');
    assert.equal(reasons[0], 'no check of the project works before the patch');
    assert.match(reasons[1]!, /^the tests of the project, with jest: no test passes before the patch: /);
    assert.equal(lines('jest-args').length, 1);
  });
});

describe('what counts against a patch', () => {
  test('not a test that fails before and after, also when its message differs', async () => {
    const { result, checks } = await decideIn({ tools: { jest: fakeJest('{ one: true, two: false }') } });
    assert.equal(result, 'passed');
    assert.equal(checks['tests']!.counts!.after.failed, 1);
  });

  test('not a result that differs once and not again, which is said', async () => {
    const { result, checks } = await decideIn({ tools: { jest: fakeJest('{ one: true, two: run !== 2 }') } });
    assert.equal(result, 'passed');
    assert.equal(checks['tests']!.why, 'the results differed once, and not in the same way again');
    assert.equal(lines('jest-args').length, 4);
  });

  test('a difference that there is no time to look at again is undecided, never passed', async (t) => {
    const hangs = fakeJest('{ one: true, two: !patched }').replace('const tests', 'if (run === 3) await new Promise(() => setInterval(() => {}, 1000));\nconst tests');
    t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.now() });
    const trying = decideIn({ tools: { jest: hangs } });
    // The time is up in the middle of the third run, however long the first two took.
    await until('the third run', trying, () => textOf('jest-runs').length === 3);
    t.mock.timers.tick(LIMIT_MS);
    const { result, reasons } = await trying;
    assert.equal(result, 'could_not_try');
    assert.match(reasons.join(), /the results differ, and there was no time left to run it once more/);
  });

  test('no tests is not tests passed', async () => {
    const { result, checks } = await decideIn({ tools: { jest: fakeJest('{}') } });
    assert.equal(result, 'could_not_try');
    assert.equal(checks['tests']!.status, 'not_run');
    const placeholder = { 'package.json': JSON.stringify({ scripts: { test: 'echo "no tests yet"' } }) };
    rmSync(join(temp, 'world'), { recursive: true });
    rmSync(join(temp, 'own'), { recursive: true });
    rmSync(join(home, 'project'), { recursive: true });
    assert.equal((await decideIn({ files: placeholder })).checks['tests']!.why, 'the project has no test script');
  });
});

describe('the other checks', () => {
  const tsc = (diagnostics: string) => `import fs from 'node:fs';
    const patched = ${IS_PATCHED};
    for (const line of ${diagnostics}) console.log(line);
    console.log(process.cwd() + '/src/a.ts');
    process.exit(patched ? 2 : 0);`;
  const files = { 'tsconfig.json': '{ "include": ["src"] }', 'package.json': '{}' };

  test('a new type error counts, with its place', async () => {
    const broken = `patched ? ["src/b.ts(3,1): error TS2304: Cannot find name 'workaround'."] : []`;
    const { result, reasons } = await decideIn({ files, tools: { tsc: tsc(broken) } });
    assert.deepEqual([result, reasons], ['failed', ["the type check with tsconfig.json: src/b.ts(3,1): error TS2304: Cannot find name 'workaround'."]]);
  });

  test('an old type error on another line does not', async () => {
    const old = `["src/b.ts(" + (patched ? 2 : 3) + ",1): error TS2304: Cannot find name 'other'."]`;
    const { result, checks } = await decideIn({ files, tools: { tsc: tsc(old) } });
    assert.equal(result, 'passed');
    assert.equal(checks['types']!.status, 'passed');
  });

  test('a type check that does not cover the changed file says nothing', async () => {
    const { result, checks } = await decideIn({ files, tools: { tsc: `console.log('/elsewhere.ts');` } });
    assert.equal(result, 'could_not_try');
    assert.equal(checks['types']!.why, 'it does not cover the changed file');
  });

  test('ESLint looks at the changed file only, and only new errors count', async () => {
    const eslint = `import fs from 'node:fs';
      const args = process.argv.slice(2);
      fs.appendFileSync(process.env.HOME + '/eslint-args', args.at(-1) + '\\n');
      const patched = ${IS_PATCHED};
      const message = (ruleId, severity, line) => ({ ruleId, severity, message: 'Not good.', line });
      const messages = [message('old', 2, patched ? 1 : 2), message('warned', 1, 1), ...(patched ? [message('fresh', 2, 1)] : [])];
      fs.writeFileSync(args[args.indexOf('--output-file') + 1], JSON.stringify([{ messages }]));
      process.exit(1);`;
    const config = { 'package.json': '{}', 'eslint.config.js': '' };
    const { result, reasons } = await decideIn({ files: config, tools: { eslint } });
    assert.deepEqual([result, reasons], ['failed', ['ESLint on src/a.ts: fresh: Not good. (line 1)']]);
    assert.deepEqual(new Set(lines('eslint-args')), new Set(['src/a.ts']));
  });

  test('a test script that we do not know counts by its exit code, and says so', async () => {
    const script = { 'package.json': JSON.stringify({ scripts: { test: 'node check.mjs' } }) };
    const check = `import fs from 'node:fs';\nif (${IS_PATCHED}) { console.log('Error: it broke at line ' + Date.now()); process.exit(3); }`;
    const { result, reasons, checks } = await decideIn({ files: { ...script, 'check.mjs': check } });
    assert.equal(result, 'failed');
    assert.match(reasons[0]!, /^the script "test" of the project: it exited 3: /);
    assert.equal(checks['tests']!.counts, null);
  });

  test('a tool that the project has not installed is not fetched', async () => {
    const { checks } = await decideIn({ files: { ...files, 'eslint.config.js': '' } });
    assert.equal(checks['types']!.why, 'the project has not installed TypeScript');
    assert.equal(checks['lint']!.why, 'the project has not installed ESLint');
    assert.equal(lines('npm-args').length, 1);
  });
});

describe('what stops a try', () => {
  test('an install that fails', async () => {
    const { result, reasons, report } = await decideIn({ install: `console.error('npm error code ERESOLVE'); process.exit(1);` });
    assert.deepEqual([result, reasons], ['could_not_try', ['the install with npm failed: npm error code ERESOLVE']]);
    assert.deepEqual(report.checks, []);
  });

  test('no lockfile, and one of a package manager that is not supported', async () => {
    const files = { 'package-lock.json': '{}', 'bun.lock': '{}', 'package.json': '{"packageManager":"bun@1.2.0"}' };
    assert.match((await decideIn({ files })).reasons[0]!, /installed with bun, which is not supported/);
  });

  test('a patch that no longer applies', async () => {
    const { result, reasons } = await decideIn({ files: { 'src/a.ts': 'something else\n' } });
    assert.equal(result, 'could_not_try');
    assert.match(reasons[0]!, /^the patch does not apply: error: patch failed: src\/a\.ts/);
  });

  test('a patch that our own repo does not have', async () => {
    const { report } = await tryIn({}, { change: { note: 'another' } });
    assert.equal(report!.problem, 'our own repo does not have this patch at that commit');
  });
});

test('the Node version comes from the project, and only when it is a plain version or range', async () => {
  const nodeFor = async (files: Record<string, string>) => {
    rmSync(join(temp, 'world'), { recursive: true, force: true });
    rmSync(join(home, 'project'), { recursive: true, force: true });
    return (await tryIn({ files })).node;
  };
  assert.equal(await nodeFor({ '.nvmrc': 'v20.1.0\n' }), 'v20.1.0');
  assert.equal(await nodeFor({ 'package.json': '{"engines":{"node":">=22.24.0 <27 || ^20"}}' }), '>=22.24.0 <27 || ^20');
  assert.equal(await nodeFor({ '.nvmrc': '24\\nevil=$(id)', 'package.json': '{"engines":{"node":"$(id)"}}' }), null);
});

describe('inputs that try to break out', () => {
  const good = { key: KEY, repo: REPO, commit: 'a'.repeat(40), note: NOTE, ours: 'b'.repeat(40) };
  const evil = ['', '$(id)', '`id`', 'x"; rm -rf ~ #', "x'; id #", 'a\nb', '--upload-pack=id', '../../etc', '${{ github.token }}', 'a b', '%0a'];

  test('are refused, each of them, and leave no result', async () => {
    assert.deepEqual(checkInputs(good), good);
    for (const name of Object.keys(good) as (keyof typeof good)[]) {
      for (const text of [...evil, `${good[name]}\n`, `${good[name]};id`, undefined, 7]) {
        assert.throws(() => checkInputs({ ...good, [name]: text }), new RegExp(`the input "${name}" is not what it should be`), `${name}: ${text}`);
      }
    }
    for (const repo of ['o/..', 'o/.', '-o/r', 'https://evil/x', 'o/r/x']) assert.throws(() => checkInputs({ ...good, repo }));
    assert.equal((await tryIn({}, { change: { repo: 'o/project; id' } })).report, null);
    assert.ok(!existsSync(join(home, 'project')));
  });

  const root = fileURLToPath(new URL('..', import.meta.url));
  const workflow = readFileSync(join(root, '.github/workflows', TRY_WORKFLOW), 'utf8');
  /** Without the comments. */
  const code = workflow.replace(/^\s*#.*$/gm, '');

  test('never get into the text of a script', () => {
    // A script is one line, or all the deeper lines after `run: |`.
    const scripts = [...code.matchAll(/^( *)(?:- )?run: (.*(?:\n\1 {2,}.*)*)/gm)].map(([, , script]) => script!);
    assert.equal(scripts.length, 3);
    for (const script of scripts) assert.doesNotMatch(script, /\$\{\{/);
  });

  test('and the workflow has no rights, no secrets, no cache, no login, and only fixed actions', () => {
    assert.match(code, /^permissions: \{\}$/m);
    assert.equal(code.match(/permissions:/g)!.length, 1);
    assert.match(code, /^on:\n {2}workflow_dispatch:\n {4}inputs:/m);
    assert.doesNotMatch(code, /secrets|token|actions\/(?:cache|checkout)|^ {2}(?:push|pull_request|schedule|workflow_run)/m);
    const uses = [...code.matchAll(/uses: (\S+)/g)].map(([, action]) => action!);
    assert.equal(uses.length, 3);
    for (const action of uses) assert.match(action, /^actions\/(?:setup-node|upload-artifact)@[0-9a-f]{40}$/);
    assert.equal(code.match(/package-manager-cache: false/g)!.length, 2);
    const [, minutes] = /^ {4}timeout-minutes: (\d+)$/m.exec(code)!;
    assert.ok(Number(minutes) <= 25);
    // Every step may fail without the job failing.
    assert.equal(code.match(/^ {6}- name:/gm)!.length, code.match(/continue-on-error: true/g)!.length);
    assert.match(code, new RegExp(`^ {2}${TRY_JOB}:$`, 'm'));
    assert.match(code, new RegExp(`name: ${TRY_ARTIFACT}\\n\\s+path: .*/try/${TRY_FILE.replace('.', String.raw`\.`)}$`, 'm'));
  });

  test('and the job needs no package, because it has none', () => {
    const seen = new Set<string>();
    const visit = (file: string) => {
      if (seen.has(file)) return;
      seen.add(file);
      for (const [, isType, from] of readFileSync(file, 'utf8').matchAll(/^import (type )?.*from '([^']+)';$/gm)) {
        if (isType !== undefined) continue;
        assert.match(from!, /^(?:node:|\.\/)/, `${file} needs ${from}`);
        if (from!.startsWith('./')) visit(join(dirname(file), from!));
      }
    };
    visit(join(root, 'src/try-job.ts'));
    assert.ok(seen.size > 8);
  });
});

describe('the machine', () => {
  test('runs the code of a project as another user, with nothing of our environment and without the network', () => {
    const options = { user: 'tester', cwd: '/home/tester/project', env: { CI: 'true' } };
    const inner = ['/usr/bin/sudo', '-n', '-u', 'tester', '--', '/usr/bin/env', '-i', '--chdir=/home/tester/project', 'CI=true', 'npm', 'x; id'];
    assert.deepEqual(asUser(['npm', 'x; id'], { ...options, hasNetwork: true }), inner);
    const offline = asUser(['npm', 'x; id'], { ...options, hasNetwork: false });
    assert.deepEqual(offline.slice(0, 5), ['/usr/bin/sudo', '-n', '--', '/usr/bin/unshare', '--net']);
    assert.deepEqual(offline.slice(-inner.length), inner);
  });

  const isGone = (pid: number) => {
    try {
      process.kill(pid, 0);
      return false;
    } catch {
      return true;
    }
  };
  /** They were killed before this, and the system only has to clear them away. Counted in looks, not in time. */
  const waitForEnd = async (pids: number[]) => {
    let looks = 0;
    for await (const _ of every(20)) {
      if (pids.every(isGone)) return;
      assert.ok(++looks < 1500, `still running: ${pids.filter((pid) => !isGone(pid))}`);
    }
  };

  test('ends a command after its time, with everything it started', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const command = ['/bin/sh', '-c', 'sleep 600 & echo $$ $! > pids; sleep 600'];
    const running = machineFor(PLAIN_PATH).run(command, { cwd: home, limitMs: 300 });
    await until('the command', running, () => textOf('pids').endsWith('\n'));
    t.mock.timers.tick(300);
    const ended = await running;
    assert.deepEqual([ended.timedOut, ended.exitCode], [true, null]);
    const pids = textOf('pids').trim().split(' ').map(Number);
    assert.equal(pids.length, 2);
    await waitForEnd(pids);
  });

  test('does not wait for what a command leaves running, and says when there is no such command', async () => {
    const machine = machineFor(PLAIN_PATH);
    const { exitCode, timedOut, stdout } = await machine.run(['/bin/sh', '-c', 'sleep 600 & echo $!'], { cwd: home, limitMs: 20_000 });
    assert.deepEqual([exitCode, timedOut], [0, false]);
    assert.match(stdout, /^\d+\n$/);
    await waitForEnd([Number(stdout)]);
    assert.equal((await machine.run(['no-such-program'], { cwd: home, limitMs: 1000 })).exitCode, null);
    writeFileSync(join(home, 'a'), 'text');
    assert.deepEqual([await machine.read(join(home, 'a')), await machine.read(join(home, 'b'))], ['text', null]);
  });
});

test('no package manager runs install scripts, or moves away from the lockfile', () => {
  const command = (name: 'npm' | 'pnpm' | 'yarn', version: string | null) => installCommand({ name, version }).command.join(' ');
  assert.match(command('npm', null), /^npm ci --ignore-scripts/);
  assert.match(command('pnpm', '10.1.0'), /^pnpm install --frozen-lockfile --ignore-scripts/);
  assert.match(command('yarn', '1.22.22'), /^yarn install --frozen-lockfile --ignore-scripts/);
  assert.match(command('yarn', '4.1.0'), /^yarn install --immutable --mode=skip-build$/);
});

describe('the report of a job is data from strangers', () => {
  const inputs = { key: KEY, repo: REPO, commit: 'a'.repeat(40), note: NOTE, ours: 'b'.repeat(40) };
  const check: CheckReport = { kind: 'tests', what: 'the tests', status: 'passed', why: null, problems: [], problemCount: 0, counts: null };
  const report: TryReport = { ...inputs, problem: null, node: 'v24', installedWith: 'npm', checks: [check] };
  const parse = (change: object) => parseReport(JSON.stringify({ ...report, ...change }), inputs);

  test('and only what it should have is kept', () => {
    assert.deepEqual(parse({ evil: 1 }), report);
    assert.deepEqual(parse({ problem: 'a\u001b[31m\nb\u202ec' }).problem, 'a [31m b c');
    assert.equal(parse({ problem: 'x'.repeat(5000) }).problem!.length, 600);
  });

  test('and anything else is refused', () => {
    assert.throws(() => parseReport('<html>', inputs), /not JSON/);
    assert.throws(() => parseReport('null', inputs), /about another key/);
    for (const change of [
      ...[{ key: 'f'.repeat(16) }, { commit: 'c'.repeat(40) }, { problem: 7 }, { checks: 'all' }, { checks: [check, check] }],
      ...[{ kind: 'x' }, { status: 'great' }, { what: null }, { problems: Array(11).fill('x') }, { problems: [{}] }, { problemCount: -1 }].map((bad) => ({ checks: [{ ...check, ...bad }] })),
      { checks: [{ ...check, status: 'failed' }] },
      { checks: [{ ...check, counts: { before: {}, after: {} } }] },
      { checks: [{ ...check, counts: { before: { passed: 1, failed: 0, skipped: 0 }, after: { passed: 0, failed: 0, skipped: 3 } } }] },
    ]) {
      assert.throws(() => parse(change), /the result of the job is not what it should be/, JSON.stringify(change));
    }
  });
});
