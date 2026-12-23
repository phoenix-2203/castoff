import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { decideFromFacts, decideVerdict as decideFrom } from '../src/verdict.ts';
import type { IssueFacts, ProbeExitCodes, Tested } from '../src/verdict.ts';

const fixedIssue: IssueFacts = {
  link: 'workaround',
  kind: 'issue',
  state: 'closed',
  stateReason: 'completed',
  merged: false,
  cannotTest: null,
};
const fixedPull: IssueFacts = { ...fixedIssue, kind: 'pull_request', stateReason: null, merged: true };
const healedRuns: ProbeExitCodes = { old: [1, 1, 1], current: [0, 0, 0] };

const tested = (version: string, exitCodes: Tested['exitCodes'], install: Tested['install'] = 'normal'): Tested => ({
  ...{ version, install, exitCodes, problem: exitCodes === null ? 'npm failed' : null },
});
/** With an old version 1.0.0 and a current one 2.0.0. */
const decideVerdict = (facts: IssueFacts, codes: ProbeExitCodes | null) => {
  const { verdict, reason } = decideFrom(facts, codes === null ? [] : [tested('1.0.0', codes.old), tested('2.0.0', codes.current)], '2.0.0');
  return { verdict, reason };
};
const verdict = (facts: IssueFacts, codes: ProbeExitCodes | null) => decideVerdict(facts, codes).verdict;

describe('probe runs', () => {
  const cases: [string, ProbeExitCodes['old'], ProbeExitCodes['current']][] = [
    ['healed', [1, 1, 1], [0, 0, 0]],
    ['still_broken', [1, 1, 1], [1, 1, 1]],
    ['not_reproduced', [0, 0, 0], [0, 0, 0]],
    // The version the project uses has the bug, so the workaround is needed, whatever came before.
    ['still_broken', [0, 0, 0], [1, 1, 1]],
    // Our probe did not work, which is not the same as a version that behaves well.
    ['could_not_tell', [2, 2, 2], [0, 0, 0]],
    ['could_not_tell', [2, 2, 2], [2, 2, 2]],
    ['could_not_tell', [2, 2, 2], [0, 1, 0]],
    ['could_not_tell', [1, 1, 1], [2, 2, 2]],
    ['could_not_tell', [0, 0, 0], [2, 2, 2]],
    ['flaky', [2, 1, 2], [0, 0, 0]],
    ['flaky', [1, 0, 1], [0, 0, 0]],
    ['flaky', [1, 1, 1], [0, 0, 1]],
    ['flaky', [1, 1, 1], [0, 2, 0]],
    ['flaky', [0, 0, 0], [0, 1, 0]],
    // Unknown is never counted as healed.
    ['error', [2, 2, 2], [null, null, null]],
    ['error', [1, 1, 1], [0, null, 0]],
    ['error', [null, null, null], [0, 0, 0]],
    ['error', [1, 1, 1], [134, 134, 134]],
    ['error', [1, 1], [0, 0, 0]],
    ['error', [1, 1, 1], []],
    ['error', [1, 1, 1, 1], [0, 0, 0]],
  ];
  for (const [expected, old, current] of cases) {
    test(`old [${old}] and current [${current}] is ${expected}`, () => {
      assert.equal(verdict(fixedIssue, { old, current }), expected);
    });
  }

  test('only 1,1,1 then 0,0,0 is healed, over every mix of exit codes', () => {
    const codes = [0, 1, 2, 134, null];
    const triples = codes.flatMap((a) => codes.flatMap((b) => codes.map((c) => [a, b, c])));
    const healed = triples.flatMap((old) =>
      triples.filter((current) => verdict(fixedIssue, { old, current }) === 'healed').map((current) => ({ old, current })),
    );
    assert.deepEqual(healed, [healedRuns]);
  });

  test('not_reproduced always means that the old version behaved well', () => {
    const codes = [0, 1, 2];
    const triples = codes.flatMap((a) => codes.flatMap((b) => codes.map((c) => [a, b, c])));
    const olds = triples.filter((old) => triples.some((current) => verdict(fixedIssue, { old, current }) === 'not_reproduced'));
    assert.deepEqual(olds, [[0, 0, 0]]);
  });

  test('a merged pull request can be healed', () => {
    assert.equal(verdict(fixedPull, healedRuns), 'healed');
  });

  test('a closed issue without a probe proves nothing', () => {
    assert.deepEqual(decideVerdict(fixedIssue, null), { verdict: 'error', reason: 'the probe was not run' });
  });

  test('an error says what broke', () => {
    assert.match(decideVerdict(fixedIssue, { old: [1, 1, 1], current: [0, null, 0] }).reason, /2\.0\.0 \(current\) exited 0, none, 0/);
  });
});

describe('more than two versions', () => {
  const bug = [1, 1, 1];
  const clean = [0, 0, 0];
  const unsure = [2, 2, 2];
  const flaky = [1, 0, 1];
  /** The current version is 2.5.0. */
  const decide = (...all: Tested[]) => decideFrom(fixedIssue, all, '2.5.0');
  const current = (codes: number[]) => tested('2.5.0', codes);

  test('healed needs one older version with the bug, wherever it is in the list', () => {
    const { verdict, versions, exitCodes } = decide(tested('2.4.0', clean), current(clean), tested('2.0.0', unsure), tested('1.9.0', bug));
    assert.deepEqual([verdict, versions, exitCodes], ['healed', { old: '1.9.0', current: '2.5.0' }, { old: bug, current: clean }]);
  });

  test('older goes by number: 2.10.0 is newer than 2.5.0', () => {
    assert.equal(decide(tested('2.10.0', bug), current(clean), tested('2.4.0', clean)).verdict, 'not_reproduced');
    assert.equal(decide(tested('10.0.0', bug), current(clean)).verdict, 'not_reproduced');
    assert.equal(decide(tested('2.10.0', bug), current(clean), tested('2.4.0', unsure)).verdict, 'could_not_tell');
  });

  test('a flaky older version does not count, for or against', () => {
    assert.equal(decide(tested('2.4.0', flaky), current(clean), tested('2.0.0', bug)).verdict, 'healed');
    assert.equal(decide(tested('2.4.0', flaky), current(clean), tested('2.0.0', clean)).verdict, 'not_reproduced');
    assert.equal(decide(tested('2.4.0', flaky), current(clean)).verdict, 'flaky');
    assert.equal(decide(tested('2.4.0', flaky), current(bug)).verdict, 'still_broken');
  });

  test('update_first names the lowest newer version without the bug', () => {
    const { verdict, updateTo } = decide(tested('4.0.0', clean), current(bug), tested('2.9.0', bug), tested('3.9.0', clean));
    assert.deepEqual([verdict, updateTo], ['update_first', '3.9.0']);
  });

  test('a newer version that is flaky or could not tell is not a reason to update', () => {
    assert.equal(decide(tested('2.4.0', bug), current(bug), tested('2.9.0', flaky), tested('3.0.0', unsure)).verdict, 'still_broken');
  });

  test('one clear pair is enough, so that no repair is due', () => {
    assert.equal(decide(tested('2.4.0', unsure), current(clean), tested('2.0.0', clean)).verdict, 'not_reproduced');
    assert.equal(decide(tested('2.4.0', unsure), current(bug), tested('3.0.0', bug)).verdict, 'still_broken');
    assert.equal(decide(tested('2.4.0', unsure), current(bug)).verdict, 'could_not_tell');
    assert.equal(decide(tested('2.4.0', unsure), current(clean), tested('2.0.0', flaky)).verdict, 'could_not_tell');
  });

  test('a version that could not be installed says nothing', () => {
    const { verdict, reason } = decide(tested('2.4.0', null), current(clean));
    assert.deepEqual([verdict, reason], ['error', 'no older version could be installed: 2.4.0 could not be installed; 2.5.0 (current) exited 0, 0, 0']);
    assert.equal(decide(tested('2.4.0', null), current(clean), tested('2.0.0', clean)).verdict, 'not_reproduced');
    assert.equal(decide(tested('2.4.0', null), current(bug)).verdict, 'still_broken');
  });

  test('with only the current version, it says what that one does', () => {
    assert.match(decide(current(clean)).reason, /^there is no older version to compare with: /);
    assert.deepEqual([clean, bug, unsure, flaky].map((codes) => decide(current(codes)).verdict), ['not_reproduced', 'still_broken', 'could_not_tell', 'flaky']);
  });

  test('two versions are only compared when both were installed in the same way', () => {
    const legacy = (version: string, codes: number[]) => tested(version, codes, 'legacy-peer-deps');
    const all = [tested('2.4.0', clean), current(clean), legacy('1.9.0', bug)];
    assert.equal(decide(...all).verdict, 'not_reproduced');
    assert.equal(decide(...all, legacy('2.5.0', clean)).verdict, 'healed');
    assert.equal(decide(...all, legacy('2.5.0', clean)).install, 'legacy-peer-deps');
    assert.equal(decide(current(clean), legacy('1.9.0', bug), legacy('2.5.0', bug)).verdict, 'flaky');
  });
});

// Each case also passes runs that would be healed, to show the facts win.
describe('issue facts', () => {
  test('a note that only mentions the link', () => {
    assert.equal(verdict({ ...fixedIssue, link: 'mention' }, healedRuns), 'not_a_workaround');
  });

  test('microsoft/playwright#20451: the link is the workaround\'s own change', () => {
    assert.equal(verdict({ ...fixedIssue, link: 'own_change' }, healedRuns), 'not_a_workaround');
  });

  test('sveltejs/kit#11601: the link is the workaround\'s own change', () => {
    assert.equal(verdict({ ...fixedPull, link: 'own_change' }, healedRuns), 'not_a_workaround');
  });

  test('nodejs/node#37737: closed as not planned', () => {
    assert.deepEqual(decideVerdict({ ...fixedIssue, stateReason: 'not_planned' }, healedRuns), {
      verdict: 'not_fixed_upstream',
      reason: 'closed as not planned',
    });
  });

  test('vitejs/vite#18103: closed without merging', () => {
    assert.deepEqual(decideVerdict({ ...fixedPull, merged: false }, healedRuns), {
      verdict: 'not_fixed_upstream',
      reason: 'closed without merging',
    });
  });

  test('still open', () => {
    assert.equal(verdict({ ...fixedIssue, state: 'open', stateReason: null }, healedRuns), 'not_fixed_upstream');
    assert.equal(verdict({ ...fixedPull, state: 'open', merged: false }, healedRuns), 'not_fixed_upstream');
  });

  test('a fixed issue is left open until a probe has run', () => {
    assert.equal(decideFromFacts(fixedIssue), null);
    assert.equal(decideFromFacts({ ...fixedIssue, state: 'open' })?.verdict, 'not_fixed_upstream');
  });

  test('cannot be tested here', () => {
    assert.deepEqual(decideVerdict({ ...fixedIssue, cannotTest: 'needs a browser' }, null), {
      verdict: 'cannot_test',
      reason: 'needs a browser',
    });
  });
});
