import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { pickVersions } from '../src/versions.ts';

// Real dates from npm. The fix is the commit that closed jsdom/jsdom#3029.
const jsdom = {
  created: '2011-11-21T00:00:00.000Z',
  modified: '2026-12-13T09:27:40.000Z',
  '30.0.1': '2026-07-29T04:18:42.378Z',
  '30.1.0': '2026-09-17T00:57:24.186Z',
  '30.1.2': '2026-10-04T09:15:00.333Z',
  '30.1.3': '2026-10-15T09:24:38.912Z',
  '31.0.0': '2026-11-05T12:15:08.988Z',
  '31.0.1': '2026-11-13T06:36:48.104Z',
  '31.3.0': '2026-12-13T09:27:39.740Z',
};
const jsdomFix = '2026-10-30T04:36:12Z';

test('the known real case: jsdom 30.1.3 and 31.0.1', () => {
  assert.deepEqual(pickVersions(jsdom, jsdomFix, '31.0.1'), { old: '30.1.3', current: '31.0.1' });
});

describe('old version', () => {
  const old = (publishedAt: Record<string, string>, fixedAt: string) => pickVersions(publishedAt, fixedAt, '2.0.0').old;
  const after = { '2.0.0': '2026-03-01T00:00:00Z' };

  test('ignores pre-releases', () => {
    const published = { '1.0.0': '2026-01-01T00:00:00Z', '2.0.0-rc.1': '2026-01-20T00:00:00Z', ...after };
    assert.equal(old(published, '2026-02-01T00:00:00Z'), '1.0.0');
  });

  test('is the highest before the fix, not a later patch of an older line', () => {
    const published = {
      '1.10.0': '2026-01-10T00:00:00Z',
      '1.9.0': '2026-01-01T00:00:00Z',
      '1.9.1': '2026-01-20T00:00:00Z',
      '0.8.7': '2026-01-25T00:00:00Z',
      ...after,
    };
    assert.equal(old(published, '2026-02-01T00:00:00Z'), '1.10.0');
  });

  test('a release at the moment of the fix is not before it', () => {
    const published = { '1.0.0': '2026-01-01T00:00:00Z', '1.0.1': '2026-02-01T00:00:00Z', ...after };
    assert.equal(old(published, '2026-02-01T00:00:00Z'), '1.0.0');
  });

  test('throws when nothing stable came before the fix', () => {
    assert.throws(() => old({ '1.0.0-beta.1': '2026-01-01T00:00:00Z', ...after }, '2026-02-01T00:00:00Z'), /no stable release was published before/);
  });

  test('throws on a bad fix date', () => {
    assert.throws(() => old(after, 'yesterday'), /not a date: yesterday/);
  });
});

describe('current version', () => {
  const versions = ['0.0.3', '0.0.4', '0.2.3', '0.2.9', '0.3.0', '1.2.3', '1.2.10', '1.10.0', '1.11.0-rc.1', '2.0.0'];
  const published = Object.fromEntries(versions.map((version) => [version, '2026-01-01T00:00:00Z']));
  const current = (wanted: string) => pickVersions(published, '2026-02-01T00:00:00Z', wanted).current;

  const cases: [string, string][] = [
    ['1.2.3', '1.2.3'],
    ['~1.2.3', '1.2.10'],
    ['^1.2.3', '1.10.0'],
    ['^0.2.3', '0.2.9'],
    ['^0.0.3', '0.0.3'],
  ];
  for (const [wanted, expected] of cases) {
    test(`${wanted} gives ${expected}`, () => assert.equal(current(wanted), expected));
  }

  test('throws when nothing matches', () => {
    assert.throws(() => current('^3.0.0'), /no stable release matches \^3\.0\.0/);
    assert.throws(() => current('^1.10.1'), /no stable release matches/);
  });

  test('throws on anything else instead of guessing', () => {
    for (const wanted of ['latest', '*', '>=1.0.0', '1.x', 'workspace:*', 'catalog:', '1.11.0-rc.1', '']) {
      assert.throws(() => current(wanted), /cannot read the wanted version/);
    }
  });
});
