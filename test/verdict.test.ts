import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { decideFromFacts, decideVerdict } from '../src/verdict.ts';
import type { IssueFacts, ProbeExitCodes } from '../src/verdict.ts';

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

const verdict = (facts: IssueFacts, codes: ProbeExitCodes | null) => decideVerdict(facts, codes).verdict;

describe('probe runs', () => {
  const cases: [string, ProbeExitCodes['old'], ProbeExitCodes['current']][] = [
    ['healed', [1, 1, 1], [0, 0, 0]],
    ['still_broken', [1, 1, 1], [1, 1, 1]],
    ['not_reproduced', [0, 0, 0], [0, 0, 0]],
    ['not_reproduced', [0, 0, 0], [1, 1, 1]],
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
    assert.match(decideVerdict(fixedIssue, { old: [1, 1, 1], current: [0, null, 0] }).reason, /current exited 0, none, 0/);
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
