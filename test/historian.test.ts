import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, test } from 'node:test';
import { readCurrentVersion, readIssue, readPublishDates, readSource } from '../src/historian.ts';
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
  const issue = (fields: object) => ({ title: 'A title', body: 'A body', state: 'closed', state_reason: null, ...fields });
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
      'repos/o/r/contents/packages/a/package.json?ref=abc': '{"dependencies":{"react":"19.0.0"}}',
      'repos/o/r/contents/package.json?ref=abc': '{"devDependencies":{"jsdom":"31.0.1"}}',
    }),
  });
  const note = { id: 'n', repo: 'o/r', path: 'packages/a/src/x y.js', text: 't', url: 'https://github.com/a/b/issues/1' };
  assert.deepEqual(await readSource(note), {
    commit: 'abc',
    text: 'the code\n',
    manifests: [
      { path: 'packages/a/package.json', wanted: { react: '19.0.0' } },
      { path: 'package.json', wanted: { jsdom: '31.0.1' } },
    ],
  });
});

describe('readCurrentVersion', () => {
  const manifests = [
    { path: 'packages/a/package.json', wanted: { react: '^19.0.0', vite: 'catalog:' } },
    { path: 'package.json', wanted: { jsdom: '31.0.1', react: '19.0.0', next: '16.0.0-rc.1' } },
  ];

  test('is the exact version from the nearest package.json', () => {
    assert.deepEqual(readCurrentVersion(manifests, 'jsdom'), { version: '31.0.1' });
  });

  test('says why when it cannot be read exactly', () => {
    const problem = (name: string) => (readCurrentVersion(manifests, name) as { problem: string }).problem;
    assert.equal(problem('react'), 'packages/a/package.json asks for react "^19.0.0", which is not an exact stable version');
    assert.match(problem('vite'), /asks for vite "catalog:"/);
    assert.match(problem('next'), /not an exact stable version/);
    assert.equal(problem('toString'), 'no package.json above the file asks for toString');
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
