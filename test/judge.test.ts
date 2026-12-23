import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import type { TestContext } from 'node:test';
import { runProbe } from '../src/judge.ts';
import type { ProbeOptions } from '../src/judge.ts';
import { decideVerdict } from '../src/verdict.ts';
import type { Tested } from '../src/verdict.ts';
import { testVersions } from '../src/version-tests.ts';
import type { Attempt } from '../src/version-tests.ts';
import { WaitError } from '../src/waiting.ts';
import { installFakes } from './fakes.ts';
import { startRegistry } from './registry.ts';
import type { FakeRegistry } from './registry.ts';

const temp = realpathSync(mkdtempSync(join(tmpdir(), 'castoff-test-')));
const parentDir = join(temp, 'work');
let registry: FakeRegistry;
let options: ProbeOptions;

before(async () => {
  mkdirSync(parentDir);
  const packages = {
    buggy: { '1.0.0': 'exports.broken = true;', '2.0.0': 'exports.broken = false;' },
    helper: { '3.1.0': `exports.version = '3.1.0';`, '3.2.0': `exports.version = '3.2.0';` },
    plugin: { '1.0.0': '', '2.0.0': '', '3.0.0': '' },
  };
  registry = await startRegistry(join(temp, 'registry'), packages, {
    'plugin@1.0.0': { helper: '^3.1.0', buggy: '^1.0.0' },
    'plugin@2.0.0': { helper: '^3.1.0', buggy: '^2.0.0' },
    'plugin@3.0.0': { helper: '^3.1.0', buggy: '*' },
  });
  options = { parentDir, registry: registry.url };
});

after(async () => {
  await registry.close();
  rmSync(temp, { recursive: true, force: true });
});

/** The old and the current version, and no more after those. */
const firstTwo = { old: '1.0.0', current: '2.0.0', below: [], above: [] };
const shown = (attempts: readonly Attempt[]) => attempts.map(({ version, install, exitCodes, said }) => [version, install, exitCodes, said]);

const exitCodes = async (version: string, probe: string, extra: ProbeOptions = {}) =>
  (await runProbe({ packageName: 'buggy', version, probe }, { ...options, ...extra })).map((run) => run.exitCode);

test('runs three times per version, and the exit codes give a verdict', async () => {
  const probe = `import buggy from 'buggy';\nprocess.exit(buggy.broken ? 1 : 0);`;
  const old = await exitCodes('1.0.0', probe);
  const current = await exitCodes('2.0.0', probe);
  assert.deepEqual({ old, current }, { old: [1, 1, 1], current: [0, 0, 0] });

  const facts = {
    link: 'workaround',
    kind: 'issue',
    state: 'closed',
    stateReason: 'completed',
    merged: false,
    cannotTest: null,
  } as const;
  const tested = (version: string, codes: Tested['exitCodes']): Tested => ({ version, install: 'normal', exitCodes: codes, problem: null });
  assert.equal(decideVerdict(facts, [tested('1.0.0', old), tested('2.0.0', current)], '2.0.0').verdict, 'healed');
});

describe('extra packages', () => {
  test('are installed at the same exact version for the old and the current run', async () => {
    const probe = `import buggy from 'buggy';
      import helper from 'helper';
      console.log('helper', helper.version);
      process.exit(buggy.broken ? 1 : 0);`;
    const request = { packageName: 'buggy', extraPackages: { helper: '3.1.0' }, probe };
    assert.deepEqual(shown(await testVersions(request, firstTwo, options)), [
      ['1.0.0', 'normal', [1, 1, 1], 'helper 3.1.0'],
      ['2.0.0', 'normal', [0, 0, 0], 'helper 3.1.0'],
    ]);
  });

  test('follow the same name and version checks', async () => {
    const withExtras = (extraPackages: Record<string, string>) =>
      runProbe({ packageName: 'buggy', version: '1.0.0', extraPackages, probe: '' }, options);
    await assert.rejects(withExtras({ '../evil': '1.0.0' }), /not an npm package name: \.\.\/evil/);
    await assert.rejects(withExtras({ helper: '^3.1.0' }), /not an exact version: \^3\.1\.0/);
    await assert.rejects(withExtras({ buggy: '2.0.0' }), /cannot also be an extra/);
  });
});

describe('the way of installing', () => {
  describe('with a real npm', () => {
    // npm adds the peer `helper` by itself in a normal install only, which shows how each version was installed.
    const probe = `import { existsSync } from 'node:fs';
      import buggy from 'buggy';
      console.log('helper', existsSync('node_modules/helper'));
      process.exit(buggy.broken ? 1 : 0);`;
    const cases = [
      ['3.0.0', 'no conflict', 'normal', 'helper true'],
      ['1.0.0', 'a conflict with the current version only', 'legacy-peer-deps', 'helper false'],
      ['2.0.0', 'a conflict with the old version only', 'legacy-peer-deps', 'helper false'],
    ] as const;
    for (const [plugin, name, way, output] of cases) {
      test(`${name}: both versions use ${way}`, async () => {
        const request = { packageName: 'buggy', extraPackages: { plugin }, probe };
        assert.deepEqual(shown(await testVersions(request, firstTwo, options)), [
          ['1.0.0', way, [1, 1, 1], output],
          ['2.0.0', way, [0, 0, 0], output],
        ]);
      });
    }
  });

  describe('with a fake npm', () => {
    const EDGES_OUT = `npm error Cannot read properties of null (reading 'edgesOut')`;
    /** Runs both versions with an npm that fails like this. Returns each call: its version, flag and folder. */
    const runWithFake = async (t: TestContext, failure: { normal: string; legacy?: string }) => {
      const dir = mkdtempSync(join(temp, 'fake-'));
      const calls = join(dir, 'calls');
      writeFileSync(calls, '');
      const npm = `
        import fs from 'node:fs';
        const legacy = process.argv.includes('--legacy-peer-deps');
        const { buggy } = JSON.parse(fs.readFileSync('package.json', 'utf8')).dependencies;
        const clean = !fs.existsSync('node_modules');
        fs.appendFileSync(${JSON.stringify(calls)}, JSON.stringify({ buggy, legacy, clean }) + '\\n');
        fs.mkdirSync('node_modules', { recursive: true });
        const failure = ${JSON.stringify(failure)}[legacy ? 'legacy' : 'normal'];
        if (failure !== undefined) { console.error(failure); process.exit(1); }`;
      const realPath = process.env['PATH'];
      t.after(() => {
        process.env['PATH'] = realPath;
      });
      process.env['PATH'] = installFakes(join(dir, 'bin'), { npm });
      const outcome = await testVersions({ packageName: 'buggy', probe: 'process.exit(0)' }, firstTwo, { parentDir }).catch(
        (error: Error) => error,
      );
      return { outcome, calls: readFileSync(calls, 'utf8').trimEnd().split('\n').map((line) => JSON.parse(line)) };
    };

    test('the edgesOut crash is tried again with the flag, in clean folders', async (t) => {
      const { outcome, calls } = await runWithFake(t, { normal: EDGES_OUT });
      assert.deepEqual((outcome as Attempt[]).map(({ install }) => install), ['legacy-peer-deps', 'legacy-peer-deps']);
      assert.deepEqual(calls, [
        { buggy: '1.0.0', legacy: false, clean: true },
        { buggy: '1.0.0', legacy: true, clean: true },
        { buggy: '2.0.0', legacy: true, clean: true },
      ]);
    });

    test('each version is tried again only once, and the error names the flag', async (t) => {
      const { outcome, calls } = await runWithFake(t, { normal: 'npm error code ERESOLVE', legacy: EDGES_OUT });
      assert.match((outcome as Error).message, /^npm install --legacy-peer-deps buggy@2\.0\.0 exited 1: .*edgesOut/);
      assert.deepEqual(calls.map(({ buggy, legacy }) => [buggy, legacy]), [['1.0.0', false], ['1.0.0', true], ['2.0.0', true]]);
    });

    test('any other failure is not tried again, also after a mere warning about ERESOLVE', async (t) => {
      const normal = 'npm warn ERESOLVE overriding peer dependency\nnpm error code ETARGET';
      const { outcome, calls } = await runWithFake(t, { normal });
      assert.match((outcome as Error).message, /^npm install buggy@2\.0\.0 exited 1: [\s\S]*ETARGET/);
      assert.deepEqual(calls.map(({ buggy, legacy }) => [buggy, legacy]), [['1.0.0', false], ['2.0.0', false]]);
    });

    test('a missing package with a limit in its name is an error, and asks for no wait', async (t) => {
      const normal = 'npm error code ETARGET\nnpm error notarget No matching version found for express-rate-limit@9.9.9.';
      const { outcome } = await runWithFake(t, { normal });
      assert.ok(outcome instanceof Error && !(outcome instanceof WaitError));
    });

    test('a lost network still asks for a wait', async (t) => {
      const { outcome, calls } = await runWithFake(t, { normal: 'npm error code ENOTFOUND' });
      assert.ok(outcome instanceof WaitError);
      assert.equal(calls.length, 1);
    });
  });
});

describe('safety limits', () => {
  test('install scripts do not run', async () => {
    const probe = `import { existsSync } from 'node:fs';
      if (!existsSync('node_modules/buggy/index.js')) process.exit(2);
      process.exit(existsSync('node_modules/buggy/script-ran') ? 1 : 0);`;
    assert.deepEqual(await exitCodes('1.0.0', probe), [0, 0, 0]);
  });

  test('the probe environment holds nothing from ours', async (t) => {
    process.env['CASTOFF_TEST_TOKEN'] = 'secret';
    t.after(() => delete process.env['CASTOFF_TEST_TOKEN']);
    // macOS adds this one itself.
    const probe = `const names = Object.keys(process.env).filter((name) => name !== '__CF_USER_TEXT_ENCODING');
      process.exit(names.length === 0 ? 0 : 1);`;
    assert.deepEqual(await exitCodes('1.0.0', probe), [0, 0, 0]);
  });

  test('npm does not see the tokens in ~/.npmrc', async (t) => {
    const home = process.env['HOME'];
    const fakeHome = join(temp, 'home');
    mkdirSync(fakeHome);
    writeFileSync(join(fakeHome, '.npmrc'), `${registry.url.replace('http:', '')}:_authToken=secret\n`);
    process.env['HOME'] = fakeHome;
    t.after(() => {
      if (home === undefined) delete process.env['HOME'];
      else process.env['HOME'] = home;
    });
    await exitCodes('1.0.0', 'process.exit(0)');
    assert.deepEqual(registry.authorizations, []);
  });

  test('the probe can read its own folder only, and cannot write or start processes', async () => {
    const secret = join(temp, 'secret.txt');
    writeFileSync(secret, 'secret');
    const probe = `import { readFileSync, writeFileSync } from 'node:fs';
      import { spawnSync } from 'node:child_process';
      const denied = (action) => {
        try { action(); return false; } catch (error) { return error.code === 'ERR_ACCESS_DENIED'; }
      };
      readFileSync('package.json');
      const ok = denied(() => readFileSync(${JSON.stringify(secret)}))
        && denied(() => writeFileSync('new.txt', ''))
        && denied(() => spawnSync('true'));
      process.exit(ok ? 0 : 1);`;
    assert.deepEqual(await exitCodes('1.0.0', probe), [0, 0, 0]);
  });

  test('a probe over the time limit is killed and has no exit code', async () => {
    const runs = await runProbe(
      { packageName: 'buggy', version: '1.0.0', probe: 'while (true) {}' },
      { ...options, probeTimeoutMs: 300 },
    );
    assert.deepEqual(runs.map(({ exitCode, timedOut }) => ({ exitCode, timedOut })), [
      { exitCode: null, timedOut: true },
      { exitCode: null, timedOut: true },
      { exitCode: null, timedOut: true },
    ]);
  });
});

describe('a crash is "could not tell", never "bug present"', () => {
  const crashes = {
    'thrown error': `throw new Error('boom')`,
    'missing import': `import 'not-installed'`,
    'syntax error': `const = 1`,
    'unhandled rejection': `Promise.reject(new Error('boom')); setTimeout(() => {}, 5000)`,
  };
  for (const [name, probe] of Object.entries(crashes)) {
    test(name, async () => {
      assert.deepEqual(await exitCodes('1.0.0', probe), [2, 2, 2]);
    });
  }

  test('the output says why', async () => {
    const [run] = await runProbe({ packageName: 'buggy', version: '1.0.0', probe: crashes['thrown error'] }, options);
    assert.match(run!.output, /boom/);
  });
});

test('only an explicit exit 0 is "bug absent"', async () => {
  assert.deepEqual(await exitCodes('1.0.0', `console.log('done')`), [2, 2, 2]);
  assert.deepEqual(await exitCodes('1.0.0', `process.exit()`), [2, 2, 2]);
  assert.deepEqual(await exitCodes('1.0.0', `await new Promise(() => {})`), [2, 2, 2]);
  assert.deepEqual(await exitCodes('1.0.0', `process.exit(0)`), [0, 0, 0]);
});

describe('the probe kit is next to every probe', () => {
  const kit = `import { couldNotTell, sleep } from './probe-kit.mjs';\n`;

  test('couldNotTell ends with exit 2 and says why', async () => {
    const probe = `${kit}couldNotTell('no focus', new Error('boom'));\nprocess.exit(0);`;
    const [run] = await runProbe({ packageName: 'buggy', version: '1.0.0', probe }, options);
    assert.equal(run!.exitCode, 2);
    assert.match(run!.output, /COULD NOT TELL: no focus Error: boom/);
  });

  test('sleep waits, and the watchdog does not hold up a probe that is done', async () => {
    const probe = `${kit}const start = Date.now();\nawait sleep(200);\nif (Date.now() - start >= 199) process.exitCode = 0;`;
    assert.deepEqual(await exitCodes('1.0.0', probe), [0, 0, 0]);
  });

  test('the watchdog stops a probe that hangs, as could not tell', async () => {
    // Runs the 30 seconds in one go.
    const probe = `import { mock } from 'node:test';
      mock.timers.enable({ apis: ['setTimeout'] });
      await import('./probe-kit.mjs');
      setInterval(() => {}, 1000);
      mock.timers.tick(30_000);`;
    const [run] = await runProbe({ packageName: 'buggy', version: '1.0.0', probe }, options);
    assert.equal(run!.exitCode, 2);
    assert.match(run!.output, /COULD NOT TELL: no answer after 30 seconds/);
  });
});

describe('install problems', () => {
  test('a version that does not exist throws with npm\'s message', async () => {
    await assert.rejects(exitCodes('9.9.9', ''), /npm install buggy@9\.9\.9 exited 1: [\s\S]*ETARGET/);
  });

  test('only plain package names and exact versions are accepted', async () => {
    for (const packageName of ['../evil', 'git+https://example.com/x', '@scope', 'a b', '']) {
      await assert.rejects(runProbe({ packageName, version: '1.0.0', probe: '' }, options), /not an npm package name/);
    }
    for (const version of ['^1.0.0', 'latest', 'file:../evil', '1.0', '']) {
      await assert.rejects(exitCodes(version, ''), /not an exact version/);
    }
  });
});

test('nothing is left on disk after success, crash, timeout or failed install', () => {
  assert.deepEqual(readdirSync(parentDir), []);
});
