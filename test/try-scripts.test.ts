import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { findInBoth, findNew, normalize, readEslint, readJest, readMocha, readTap } from '../src/try-outputs.ts';
import { findTestCommands, isTestFile, splitArgs } from '../src/try-scripts.ts';

const problem = (key: string) => ({ key, text: key });

describe('how a project runs its tests', () => {
  const find = (scripts: Record<string, string>, above?: Record<string, string>) =>
    findTestCommands([{ dir: above === undefined ? '.' : 'packages/a', scripts }, ...(above === undefined ? [] : [{ dir: '.', scripts: above }])]);

  test('is read from its scripts, with the variables that they set', () => {
    assert.deepEqual(find({ test: 'cross-env TZ=UTC NODE_ENV=test jest --config "a b.js" src' }), [
      { runner: 'jest', tool: ['jest'], args: ['--config', 'a b.js', 'src'], env: { TZ: 'UTC', NODE_ENV: 'test' }, dir: '.' },
    ]);
    const names = (script: string) => find({ test: script }).map(({ runner, tool }) => [runner, ...tool].join(' '));
    assert.deepEqual(names('eslint . && vitest run'), ['vitest vitest']);
    assert.deepEqual(names('nyc mocha test/*.js'), ['mocha mocha']);
    assert.deepEqual(names('npx ava'), ['ava ava']);
    assert.deepEqual(names('react-scripts test --watchAll=false'), ['jest react-scripts test']);
    assert.deepEqual(names('turbo run test'), []);
    assert.deepEqual(names('rm -rf jest'), []);
    const [modules] = find({ test: 'node --experimental-vm-modules node_modules/jest/bin/jest.js' });
    assert.deepEqual([modules!.runner, modules!.env], ['jest', { NODE_OPTIONS: '--experimental-vm-modules' }]);
  });

  test('is followed from script to script, also to the root, with what is added on the way', () => {
    const above = { test: 'pnpm test:node', 'test:unit': 'cross-env TZ=UTC vitest', 'test:node': 'cross-env SCOPE=node pnpm test:unit' };
    const found = find({ test: 'pnpm --workspace-root test:unit --project "*:a"' }, above);
    assert.deepEqual(found.map(({ args, env, dir }) => [args, env, dir]), [
      [['--project', '*:a'], { TZ: 'UTC' }, '.'],
      [[], { SCOPE: 'node', TZ: 'UTC' }, '.'],
      [[], { TZ: 'UTC' }, '.'],
    ]);
    assert.deepEqual(find({ test: 'npm run test' }), []);
    assert.deepEqual(find({ test: 'npm run unit -- --config x', unit: 'jest' })[0]!.args, ['--config', 'x']);
  });

  test('keeps its own options, and leaves out what watches, writes or shows', () => {
    assert.deepEqual(splitArgs('jest', ['--watch', '--coverage', '--config', 'x.js', '--reporters', 'dots', '-u', '--bail', '1', '--runInBand', 'src']), {
      options: ['--config', 'x.js', '--runInBand'],
      files: ['src'],
    });
    assert.deepEqual(splitArgs('vitest', ['run', '--project', 'a', '--reporter=dot']), { options: ['--project', 'a'], files: [] });
    assert.deepEqual(splitArgs('mocha', ['-r', 'ts-node/register', '-u', 'tdd', '-R', 'spec', 'test/**/*.ts']), {
      options: ['-r', 'ts-node/register', '-u', 'tdd'],
      files: ['test/**/*.ts'],
    });
  });

  test('a setup file is not a test itself', () => {
    for (const path of ['src/a.test.js', 'src/a-spec.tsx', 'src/__tests__/a.ts', 'a_test.mjs']) assert.ok(isTestFile(path), path);
    for (const path of ['src/setupTests.js', 'test/setup.ts', 'src/__tests__/setup.ts', 'src/test.md', 'src/latest.js']) assert.ok(!isTestFile(path), path);
  });
});

test('messages are compared without line numbers, times and paths', () => {
  const same = [
    ['Cannot find /a/b/c.ts:12:5 in 30 ms', 'Cannot find /x/c.ts:9:1 in 4 ms'],
    ['failed at line 12 after 1.5s', 'failed at line 7 after 20ms'],
    ['\u001b[31mbad\u001b[39m  a.ts(1,2)', 'bad a.ts(30,4)'],
    ['at 2026-12-23T10:00:00Z it broke', 'at 2027-01-01T11:30:00Z it broke'],
  ] as const;
  for (const [one, other] of same) assert.equal(normalize(one), normalize(other));
  assert.notEqual(normalize('expected 1 to be 2'), normalize('expected 1 to be 3'));
  assert.notEqual(normalize("Cannot find name 'a'."), normalize("Cannot find name 'b'."));
});

test('the same problem twice is new when it was there once', () => {
  assert.deepEqual(findNew([problem('a')], [problem('a'), problem('a'), problem('b')]), [problem('a'), problem('b')]);
  assert.deepEqual(findNew([problem('a'), problem('b')], [problem('a')]), []);
  assert.deepEqual(findInBoth([problem('a'), problem('b')], [problem('b'), problem('c')]), [problem('b')]);
});

describe('the results of the tools', () => {
  test('Jest and Vitest: a file that breaks as a whole is a problem too', () => {
    const text = JSON.stringify({
      testResults: [
        { name: '/p/a.test.ts', status: 'passed', assertionResults: [{ status: 'passed', fullName: 'x' }, { status: 'skipped', fullName: 'y' }] },
        { name: '/p/b.test.ts', status: 'failed', message: '\nCannot find module', assertionResults: [] },
      ],
    });
    const side = readJest(text, '/p')!;
    assert.deepEqual(side.counts, { passed: 1, failed: 0, skipped: 1 });
    assert.deepEqual(side.problems, [{ key: 'b.test.ts as a whole', text: 'b.test.ts fails as a whole: Cannot find module' }]);
    assert.equal(readJest('not json', '/p'), null);
  });

  test('Mocha, after other output', () => {
    const json = JSON.stringify({ stats: {}, passes: [{}], pending: [], failures: [{ fullTitle: 'a b', err: { message: 'no' } }] }, null, 2);
    const side = readMocha(`hello {\n${json}\n`)!;
    assert.deepEqual([side.counts, side.problems], [{ passed: 1, failed: 1, skipped: 0 }, [{ key: 'a b', text: '"a b" fails: no' }]]);
    assert.equal(readMocha('Error: no'), null);
  });

  test('AVA', () => {
    const side = readTap('TAP version 13\nok 1 - a\nnot ok 2 - b\nok 3 - c # SKIP\n1..3\n')!;
    assert.deepEqual([side.counts, side.problems], [{ passed: 1, failed: 1, skipped: 1 }, [{ key: 'b', text: '"b" fails' }]]);
    assert.equal(readTap('nothing'), null);
  });

  test('ESLint that ignores the file says nothing', () => {
    const ignored = JSON.stringify([{ messages: [{ ruleId: null, severity: 1, message: 'File ignored because of a matching ignore pattern.' }] }]);
    assert.equal(readEslint(ignored)!.unusable, 'ESLint ignores the file');
    assert.equal(readEslint('Oops'), null);
  });
});
