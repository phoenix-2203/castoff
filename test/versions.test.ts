import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { highestStable, isRange, pickVersions, planVersions } from '../src/versions.ts';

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

describe('the versions to go on with', () => {
  // One a day, in the order they came out.
  const releases = (...versions: string[]) =>
    Object.fromEntries(versions.map((version, i) => [version, new Date(Date.UTC(2026, 0, i + 1)).toISOString()]));
  /** Opened and closed at noon, after that many releases. */
  const plan = (published: Record<string, string>, opened: number, closed: number, current: string) => {
    const noon = (day: number) => new Date(Date.UTC(2026, 0, day, 12)).toISOString();
    return planVersions(published, { openedAt: noon(opened), fixedAt: noon(closed) }, current);
  };

  test('below: the one of the opening day, the first of the major, the last of the major before', () => {
    const published = releases('1.0.0', '1.9.0', '1.10.0', '3.0.0', '3.1.0', '3.2.0', '3.3.0', '3.4.0');
    assert.deepEqual(plan(published, 5, 7, '3.4.0'), { old: '3.3.0', current: '3.4.0', below: ['3.1.0', '3.0.0', '1.10.0'], above: [] });
  });

  test('above: the highest of the same major, then of each later one', () => {
    const published = releases('1.0.0', '1.1.0', '1.2.0', '2.0.0', '4.0.0', '4.10.0', '4.9.0', '5.0.0-rc.1');
    assert.deepEqual(plan(published, 1, 1, '1.1.0'), { old: '1.0.0', current: '1.1.0', below: [], above: ['1.2.0', '2.0.0', '4.10.0'] });
  });

  test('a closing day of a newer major gives an old version above the current one, and older ones below it', () => {
    const published = releases('1.0.0', '1.1.0', '1.2.0', '2.0.0', '2.1.0');
    assert.deepEqual(plan(published, 4, 4, '1.2.0'), { old: '2.0.0', current: '1.2.0', below: ['1.1.0', '1.0.0'], above: ['2.1.0'] });
  });

  test('no version is named twice, and none is made up', () => {
    assert.deepEqual(plan(releases('1.0.0', '2.0.0'), 1, 1, '2.0.0'), { old: '1.0.0', current: '2.0.0', below: [], above: [] });
    assert.deepEqual(plan(releases('1.0.0'), 1, 1, '1.0.0'), { old: '1.0.0', current: '1.0.0', below: [], above: [] });
  });
});

test('highestStable goes by number and leaves out pre-releases', () => {
  assert.equal(highestStable(['1.9.0', '1.10.0', '2.0.0-rc.1', '1.2.0']), '1.10.0');
  assert.equal(highestStable(['2.0.0-rc.1']), undefined);
});

test('isRange tells ranges from everything else package.json can hold', () => {
  for (const range of ['^1.2.3', '~1.2', '1.x', '*', '', '>=1.0.0 <2.0.0', '>= 1.2', '^1 || ^2', '1.0.0 - 2.0.0', '^2.0.0-rc.1']) {
    assert.equal(isRange(range), true, range);
  }
  for (const other of ['latest', 'next', 'catalog:', 'workspace:*', 'npm:other@^1.0.0', 'github:o/r', 'o/r', 'file:../x', 'https://a.b/c.tgz']) {
    assert.equal(isRange(other), false, other);
  }
});

describe('current version', () => {
  const published = Object.fromEntries(
    ['1.2.3', '1.10.0', '1.11.0-rc.1'].map((version) => [version, '2026-01-01T00:00:00Z']),
  );
  const current = (wanted: string) => pickVersions(published, '2026-02-01T00:00:00Z', wanted).current;

  test('is the exact version asked for, even when a newer one exists', () => {
    assert.equal(current('1.2.3'), '1.2.3');
  });

  test('throws when that version is not on npm', () => {
    assert.throws(() => current('1.2.4'), /1\.2\.4 is not on npm/);
  });

  test('throws on anything but an exact stable version instead of guessing', () => {
    for (const wanted of ['^1.2.3', '~1.2.3', 'latest', '*', '>=1.0.0', '1.x', 'workspace:*', 'catalog:', '1.11.0-rc.1', '']) {
      assert.throws(() => current(wanted), /not an exact stable version/);
    }
  });
});
