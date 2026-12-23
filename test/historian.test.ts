import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, test } from 'node:test';
import { readCurrentVersion, readHelperVersion, readIssue, readPublishDates, readSource } from '../src/historian.ts';
import { decideFromFacts } from '../src/verdict.ts';
import { WaitError } from '../src/waiting.ts';
import { fakeGh, installFakes } from './fakes.ts';

const realPath = process.env['PATH'];
let temp: string;
beforeEach(() => {
  temp = mkdtempSync(join(tmpdir(), 'castoff-test-'));
});
afterEach(() => {
  process.env['PATH'] = realPath;
  rmSync(temp, { recursive: true, force: true });
});
const use = (programs: Record<string, string>) => {
  process.env['PATH'] = installFakes(join(temp, 'bin'), programs);
};

describe('readIssue', () => {
  // What the GitHub API said about each of these on 22 Dec 2026.
  const issue = (fields: object) => ({ title: 'A title', body: 'A body', state: 'closed', state_reason: null, created_at: '2020-08-26T08:03:35Z', ...fields });
  const responses = {
    'repos/jsdom/jsdom/issues/3029': issue({ state_reason: 'completed', closed_at: '2026-10-30T04:36:12Z' }),
    'repos/nodejs/node/issues/37737': issue({ state_reason: 'not_planned', closed_at: '2025-03-28T09:55:26Z' }),
    'repos/vitejs/vite/issues/18103': issue({ closed_at: '2026-07-12T17:30:30Z', pull_request: { merged_at: null } }),
    'repos/sveltejs/kit/issues/11601': issue({
      body: null,
      closed_at: '2024-01-11T20:15:04Z',
      pull_request: { merged_at: '2024-01-11T20:15:03Z' },
    }),
  };
  const verdictFor = async (url: string) =>
    decideFromFacts({ ...(await readIssue(url)), link: 'workaround', cannotTest: null })?.reason;

  test('reads a fixed issue', async () => {
    use({ gh: fakeGh(responses) });
    assert.deepEqual(await readIssue('https://github.com/jsdom/jsdom/issues/3029'), {
      kind: 'issue',
      state: 'closed',
      stateReason: 'completed',
      merged: false,
      title: 'A title',
      body: 'A body',
      openedAt: '2020-08-26T08:03:35Z',
      fixedAt: '2026-10-30T04:36:12Z',
    });
  });

  test('uses the merge date of a pull request', async () => {
    use({ gh: fakeGh(responses) });
    const pull = await readIssue('https://github.com/sveltejs/kit/pull/11601');
    assert.deepEqual([pull.kind, pull.merged, pull.fixedAt, pull.body], ['pull_request', true, '2024-01-11T20:15:03Z', '']);
  });

  test('nodejs/node#37737 and vitejs/vite#18103 are not fixed upstream', async () => {
    use({ gh: fakeGh(responses) });
    assert.equal(await verdictFor('https://github.com/nodejs/node/issues/37737'), 'closed as not planned');
    assert.equal(await verdictFor('https://github.com/vitejs/vite/pull/18103'), 'closed without merging');
  });

  test('a rate limit asks for a wait, a missing issue does not', async () => {
    use({ gh: `console.error('gh: API rate limit exceeded (HTTP 403)'); process.exit(1);` });
    await assert.rejects(readIssue('https://github.com/a/b/issues/1'), WaitError);
    use({ gh: fakeGh({}) });
    await assert.rejects(readIssue('https://github.com/a/b/issues/1'), (error: Error) => {
      return !(error instanceof WaitError) && /Not Found/.test(error.message);
    });
  });
});

test('readSource reads the file and every package.json above it from one commit', async () => {
  use({
    gh: fakeGh({
      'repos/o/r/commits/HEAD': { sha: 'abc' },
      'repos/o/r/contents/packages/a/src/x%20y.js?ref=abc': 'the code\n',
      'repos/o/r/contents/packages/a/package.json?ref=abc': '{"dependencies":{"react":"19.0.0"},"peerDependencies":{"react":"*","vue":"^3"}}',
      'repos/o/r/contents/package.json?ref=abc': '{"devDependencies":{"jsdom":"31.0.1"}}',
    }),
  });
  const note = { id: 'n', repo: 'o/r', path: 'packages/a/src/x y.js', text: 't', url: 'https://github.com/a/b/issues/1' };
  assert.deepEqual(await readSource(note), {
    commit: 'abc',
    text: 'the code\n',
    manifests: [
      { path: 'packages/a/package.json', wanted: { react: '19.0.0', vue: '^3' } },
      { path: 'package.json', wanted: { jsdom: '31.0.1' } },
    ],
  });
});

test('readSource at a known commit does not ask for the newest one', async () => {
  use({ gh: fakeGh({ 'repos/o/r/contents/x.js?ref=known': 'then\n' }) });
  const note = { id: 'n', repo: 'o/r', path: 'x.js', text: 't', url: 'https://github.com/a/b/issues/1' };
  assert.deepEqual(await readSource(note, undefined, 'known'), { commit: 'known', text: 'then\n', manifests: [] });
});

describe('readCurrentVersion', () => {
  const manifests = [
    {
      path: 'packages/a/package.json',
      wanted: { react: '^19.0.0', vite: 'catalog:', yarned: 'npm:^2.0.0', forked: 'github:o/forked', next: '^16.0.0-rc.1', tagged: 'latest' },
    },
    { path: 'package.json', wanted: { jsdom: '31.0.1', react: '19.0.0' } },
  ];
  const read = (name: string) => readCurrentVersion('o/r', { commit: 'abc', manifests }, name);
  const listing = (...names: string[]) => names.map((name) => ({ name }));
  const lock = (versions: Record<string, string>) => {
    const lines = Object.entries(versions).map(([name, version]) => `      ${name}:\n        version: ${version}\n`);
    return `importers:\n  packages/a:\n    dependencies:\n${lines.join('')}`;
  };
  /** npm answers for a range with every version in it. */
  const npm = `
    if (process.argv[3] === 'react@^19.0.0') console.log('["19.0.0","19.2.0","19.10.0","19.11.0-rc.1"]');
    else { console.error('npm error 404 No match found for version ' + process.argv[3]); process.exit(1); }`;

  test('is the exact version in the nearest package.json, without looking further', async () => {
    use({ gh: 'process.exit(1);', npm: 'process.exit(1);' });
    assert.deepEqual(await read('jsdom'), { version: '31.0.1', from: 'package.json' });
  });

  test('is the one in the lockfile above the package.json that asked', async () => {
    use({
      gh: fakeGh({
        'repos/o/r/contents/packages/a?ref=abc': listing('package.json', 'src'),
        'repos/o/r/contents/packages?ref=abc': listing('a'),
        'repos/o/r/contents/?ref=abc': listing('package.json', 'pnpm-lock.yaml'),
        'repos/o/r/contents/pnpm-lock.yaml?ref=abc': lock({ react: '19.2.0', vite: '8.0.1', next: '16.0.0-rc.4' }),
      }),
      npm,
    });
    assert.deepEqual(await read('react'), { version: '19.2.0', from: 'pnpm-lock.yaml' });
    assert.deepEqual(await read('vite'), { version: '8.0.1', from: 'pnpm-lock.yaml' });
    assert.deepEqual(await read('next'), { problem: 'pnpm-lock.yaml holds next 16.0.0-rc.4, which is a pre-release' });
  });

  test('without a readable lockfile, is the highest stable one the range allows', async () => {
    const fromRange = { version: '19.10.0', from: 'the range ^19.0.0 in packages/a/package.json' };
    use({ gh: fakeGh({}), npm });
    assert.deepEqual(await read('react'), fromRange);
    const broken = { 'repos/o/r/contents/?ref=abc': listing('yarn.lock'), 'repos/o/r/contents/yarn.lock?ref=abc': '<<<<<<<' };
    use({ gh: fakeGh(broken), npm });
    assert.deepEqual(await read('react'), fromRange);
  });

  test('says why when neither works', async () => {
    use({ gh: fakeGh({}), npm });
    const problem = async (name: string) => ((await read(name)) as { problem: string }).problem;
    assert.match(await problem('forked'), /asks for forked "github:o\/forked", which is not a version from npm/);
    assert.match(await problem('vite'), /asks for vite "catalog:", and no readable lockfile says which version that is/);
    assert.match(await problem('tagged'), /asks for tagged "latest", and no readable lockfile/);
    assert.match(await problem('yarned'), /asks for yarned "\^2\.0\.0", which no stable release matches/);
    assert.equal(await problem('toString'), 'no package.json above the file asks for toString');
  });

  test('a package that no package.json names is read from the lockfile when there is one version of it', async () => {
    const packages = ['vitest@4.0.0', 'ws@8.0.0', 'ws@7.0.0', 'beta@1.0.0-rc.1'].map((name) => `  ${name}:\n    dev: true\n`);
    use({
      gh: fakeGh({
        'repos/o/r/contents/?ref=abc': listing('pnpm-lock.yaml'),
        'repos/o/r/contents/pnpm-lock.yaml?ref=abc': `packages:\n${packages.join('')}`,
      }),
      npm,
    });
    const from = 'pnpm-lock.yaml (the only version there, no package.json asks for it)';
    assert.deepEqual(await read('vitest'), { version: '4.0.0', from });
    assert.deepEqual(await read('ws'), {
      problem: 'no package.json above the file asks for ws, and pnpm-lock.yaml holds several versions: 8.0.0, 7.0.0',
    });
    assert.deepEqual(await read('beta'), { problem: `${from} holds beta 1.0.0-rc.1, which is a pre-release` });
    assert.deepEqual(await read('toString'), { problem: 'no package.json above the file asks for toString' });
  });

  test('waits when GitHub or npm is limited, instead of falling back', async () => {
    use({ gh: `console.error('gh: API rate limit exceeded (HTTP 403)'); process.exit(1);`, npm });
    await assert.rejects(read('react'), WaitError);
    use({ gh: fakeGh({}), npm: `console.error('npm error code E429'); process.exit(1);` });
    await assert.rejects(read('react'), WaitError);
  });
});

describe('readHelperVersion', () => {
  const from = 'a helper, not from the project';
  const answer = async (found: unknown) => {
    use({ npm: `console.log(${JSON.stringify(JSON.stringify(found))})` });
    return readHelperVersion('helper');
  };
  const needs = (version: string, node: string) => ({ version, 'engines.node': node });

  test('is the highest stable one that runs on our Node, whatever order npm has', async () => {
    const found = [needs('1.0.0', '>=4'), needs('3.0.0', '>=999'), needs('2.10.0', '>=18 || ^4'), needs('2.9.0', '>=18'), needs('4.0.0-rc.1', '>=18')];
    assert.deepEqual(await answer(found), { version: '2.10.0', from });
    assert.deepEqual(await answer([needs('1.0.0', '>=999'), { version: '1.1.0' }]), { version: '1.1.0', from });
  });

  test('reads what npm says when no version names a Node, or when there is one version', async () => {
    assert.deepEqual(await answer(['1.0.0', '1.1.0', '1.0.1']), { version: '1.1.0', from });
    assert.deepEqual(await answer('1.0.0'), { version: '1.0.0', from });
    assert.deepEqual(await answer(needs('1.0.0', '>=18')), { version: '1.0.0', from });
  });

  test('says so when there is none, and waits for a lost network', async () => {
    const problem = `no stable version of helper on npm runs on our Node ${process.versions.node}`;
    assert.deepEqual(await answer([needs('1.0.0', '>=999')]), { problem });
    use({ npm: `console.error('npm error code E404'); process.exit(1)` });
    assert.deepEqual(await readHelperVersion('helper'), { problem });
    use({ npm: `console.error('npm error code ENOTFOUND'); process.exit(1)` });
    await assert.rejects(readHelperVersion('helper'), WaitError);
  });
});

describe('readPublishDates', () => {
  test('leaves out unpublished versions', async () => {
    const time = { created: 'x', '1.0.0': '2026-01-01T00:00:00Z', '1.0.1': '2026-01-02T00:00:00Z' };
    use({ npm: `console.log(${JSON.stringify(JSON.stringify({ time, versions: '1.0.0' }))})` });
    assert.deepEqual(await readPublishDates('buggy'), { '1.0.0': '2026-01-01T00:00:00Z' });
  });

  test('waits when npm has no network', async () => {
    use({ npm: `console.error('npm error code ENOTFOUND'); process.exit(1)` });
    await assert.rejects(readPublishDates('buggy'), WaitError);
    await assert.rejects(readPublishDates('--registry=http://evil'), /not an npm package name/);
  });
});
