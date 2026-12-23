import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, test } from 'node:test';
import type { LogLine } from '../src/clock.ts';
import { saveReport, writeReport } from '../src/report.ts';
import { ReviewLog } from '../src/review-log.ts';
import type { ReadReview, ReviewResult } from '../src/review-log.ts';
import { applyTries, TryLog } from '../src/try-log.ts';
import type { Try } from '../src/try-log.ts';
import type { CheckReport, TryResult } from '../src/try-report.ts';
import { madeUpNight } from './made-up-night.ts';

/** A log with these events, a minute apart. */
function logOf(events: Partial<LogLine>[], start: object = {}): LogLine[] {
  const all = [{ event: 'start', result: start }, ...events, { event: 'stop', result: { reason: 'all notes done' } }];
  return all.map((line, i) => ({
    time: new Date(Date.parse('2026-12-22T21:00:00Z') + i * 60_000).toISOString(),
    noteId: null,
    role: null,
    event: '',
    result: null,
    ...line,
  }));
}

const gate = { pull: 3, url: 'https://github.com/phoenix-2203/castoff/pull/3', commit: 'c1', merged: true, says: 'merged', isLate: false };

/** All the lines about one note. */
function noteLines(id: string, verdict: string, extra: object = {}, looked: object = {}): Partial<LogLine>[] {
  const versions = { packageName: 'jsdom', versions: { old: '30.1.3', current: '31.0.1' }, extraPackages: {}, currentFrom: { jsdom: 'pnpm-lock.yaml' }, ...looked };
  return [
    { noteId: id, event: 'note_start', result: { repo: 'o/r', path: `${id}.js`, url: 'https://github.com/a/b/issues/1' } },
    { noteId: id, role: 'historian', event: 'step_start' },
    { noteId: id, role: 'historian', event: 'step_done', result: versions },
    { noteId: id, event: 'verdict', result: { verdict, reason: `why ${id}`, patch: null, remarks: null, gate: null, ...extra } },
  ];
}

const healed = { patch: 'runs/x/probes/good/removal.patch', remarks: 'I removed it.', gate };
const section = (report: string, title: string) => report.split(`\n## ${title}\n`)[1]!.split('\n## ')[0]!;

test('the first line counts every verdict, the errors too, and how many can come off', () => {
  const first = (...events: Partial<LogLine>[][]) => writeReport('x', logOf(events.flat())).split('\n')[0];
  assert.equal(first(noteLines('good', 'healed', healed)), '# 1 note got a verdict (0 errors) and 1 workaround can come off');
  assert.equal(
    first(noteLines('good', 'healed', healed), noteLines('b', 'still_broken'), noteLines('c', 'error')),
    '# 3 notes got a verdict (1 error) and 1 workaround can come off',
  );
  assert.equal(first(), '# 0 notes got a verdict (0 errors) and 0 workarounds can come off');
  assert.match(writeReport('x', logOf([], { rehearsal: true })), /^# Rehearsal: 0 notes/);
});

test('a recheck says first which run it rechecks, and compares the verdicts', () => {
  const recheck = { run: 'first', leftOut: 5, before: { error: 1, not_reproduced: 2 }, leftOutBefore: { healed: 4, 'no verdict': 1 } };
  const half = { noteId: 'half', event: 'note_start', result: { repo: 'o/r', path: 'half.js', url: 'https://github.com/a/b/issues/2' } };
  const lines = logOf([...noteLines('good', 'healed', healed), ...noteLines('b', 'update_first', { updateTo: '32.0.0' }), half], { recheck });
  const [title, , how, table] = writeReport('second', lines).split('\n\n');
  assert.equal(title, '# Recheck of `first`: 2 notes got a verdict (0 errors) and 1 workaround can come off');
  assert.equal(how, 'This run does 3 notes of the run `first` again. 5 notes were left out, and nothing about those has changed.');
  assert.match(table!, /^\| Verdict \| Before \| Now \| Left out \|\n/);
  for (const row of ['`healed` | 0 | 1 | 4', '`update_first` | 0 | 1 | 0', '`not_reproduced` | 2 | 0 | 0', '`error` | 1 | 0 | 0', 'no verdict | 0 | 1 | 1']) {
    assert.ok(table!.includes(`| ${row} |`), row);
  }
  // Any other run has neither.
  assert.doesNotMatch(writeReport('x', logOf([])), /Recheck|Before/);
});

test('the total of the first line is the total of the table', () => {
  const half = { noteId: 'half', event: 'note_start', result: { repo: 'o/r', path: 'half.js', url: 'https://github.com/a/b/issues/2' } };
  const report = writeReport('x', logOf([...noteLines('good', 'healed', healed), ...noteLines('b', 'error'), ...noteLines('c', 'flaky'), half]));
  const rows = [...section(report, 'Verdicts').matchAll(/^\| `\w+` \| (\d+) \|/gm)].map(([, notes]) => Number(notes));
  assert.equal(rows.reduce((total, notes) => total + notes, 0), 3);
  assert.match(report, /^# 3 notes got a verdict \(1 error\)/);
});

describe('each part', () => {
  test('beside every patch it says that the tests were not run, and beside the version where it is from', () => {
    const report = writeReport('x', logOf([...noteLines('good', 'healed', healed), ...noteLines('other', 'healed', healed)]));
    const proven = section(report, 'What is proven');
    assert.equal(proven.match(/removal\.patch`\. \*\*The project's own tests were not run\.\*\*/g)!.length, 2);
    assert.match(proven, /in `jsdom 30\.1\.3`, and gone in `jsdom 31\.0\.1`, which the project uses \(read from pnpm-lock\.yaml\)/);
    assert.match(proven, /Pull request: https:\/\/github\.com\/phoenix-2203\/castoff\/pull\/3, merged/);
    assert.match(section(report, 'What was not tested'), /No project's own test suite was run/);
  });

  test('a version from a range and extra packages name their source', () => {
    const looked = { extraPackages: { 'react-dom': '19.0.0' }, currentFrom: { jsdom: 'the range ^31.0.0 in package.json', 'react-dom': 'yarn.lock' } };
    const report = writeReport('x', logOf(noteLines('good', 'healed', healed, looked)));
    assert.match(report, /read from the range \^31\.0\.0 in package\.json/);
    assert.match(report, /Tested together with `react-dom 19\.0\.0` \(read from yarn\.lock\)/);
  });

  test('a helper is never said to be from the project', () => {
    const looked = { packageName: 'react', extraPackages: { jsdom: '28.1.0' }, currentFrom: { react: 'package.json', jsdom: 'a helper, not from the project' } };
    const tested = [{ version: '18.0.0', install: 'normal', exitCodes: [1, 1, 1], problem: null }];
    const lines = [...noteLines('good', 'healed', healed, looked), ...noteLines('broken', 'still_broken', { tested }, looked)];
    const proven = section(writeReport('x', logOf(lines)), 'What is proven');
    assert.match(proven, /- Tested together with `jsdom 28\.1\.0` \(a helper, not from the project\)\n/);
    assert.match(proven, /`18\.0\.0` has the bug, each together with `jsdom 28\.1\.0` \(a helper, not from the project\)/);
    assert.doesNotMatch(proven, /read from a helper/);
  });

  test('what needs a person is listed', () => {
    const open = { ...gate, merged: false, says: 'SonarQube failed it, also after one repair' };
    const needs = section(
      writeReport('x', logOf([...noteLines('open', 'healed', { ...healed, gate: open }), ...noteLines('shaky', 'flaky'), ...noteLines('no-bug', 'not_reproduced')])),
      'What needs you',
    );
    assert.match(needs, /Look at the open pull request https:\S+pull\/3 for `open`: SonarQube failed it/);
    assert.match(needs, /`shaky\.js`.*The runs disagree/);
    assert.match(needs, /`no-bug\.js`.*did not show the bug in `jsdom 30\.1\.3`/);
    assert.match(needs, /run the project's own tests/);
  });

  const ran = (version: string, code: number | null) => ({
    ...{ version, install: 'normal', exitCodes: code === null ? null : [code, code, code], problem: code === null ? 'npm failed' : null },
  });

  test('update first needs a person, and says no more about the newer version than what was tested', () => {
    const tested = [ran('30.1.3', 1), ran('31.0.1', 1), ran('31.3.0', 1), ran('32.0.0', 0)];
    const report = writeReport('x', logOf(noteLines('later', 'update_first', { tested, updateTo: '32.0.0' })));
    const needs = section(report, 'What needs you');
    assert.match(needs, /- Update first: `o\/r`, `later\.js`.* The bug is in `jsdom 31\.0\.1`, which the project uses \(read from pnpm-lock\.yaml\)\./);
    assert.match(needs, /The first one we tested without the bug is `jsdom 32\.0\.0`\./);
    assert.match(needs, /Versions tried: `30\.1\.3` has the bug, `31\.0\.1` has the bug, `31\.3\.0` has the bug, `32\.0\.0` does not have it\n/);
    assert.doesNotMatch(section(report, 'What is proven'), /later\.js/);
    assert.match(section(report, 'Verdicts'), /\| `update_first` \| 1 \| 0 \|/);
    assert.match(report, /^# 1 note got a verdict \(0 errors\) and 0 workarounds can come off/);
  });

  test('still needed lists the versions that were tried', () => {
    const tested = [ran('30.1.3', 1), ran('31.0.1', 1), ran('31.3.0', null), ran('32.0.0', 2)];
    const proven = section(writeReport('x', logOf(noteLines('broken', 'still_broken', { tested, updateTo: null }))), 'What is proven');
    assert.match(proven, /Still needed\n\n- .*`31\.3\.0` could not be installed, `32\.0\.0` could not tell\n/);
  });

  test('still needed says how many newer versions the limit left out', () => {
    const tested = [ran('30.1.3', 1), ran('31.0.1', 1), ran('40.0.0', 1)];
    const proven = section(writeReport('x', logOf(noteLines('broken', 'still_broken', { tested, updateTo: null, newerNotTested: 3 }))), 'What is proven');
    assert.match(proven, /`40\.0\.0` has the bug\. 3 newer versions were not tested, because of the limit\n/);
  });

  test('the version that showed the bug is named, also when it was not the first one tried', () => {
    const judged = { said: { old: 'a', current: 'b' }, versions: { old: '29.0.0', current: '31.0.1' } };
    const [start, ...rest] = noteLines('good', 'healed', healed);
    const lines = [start!, ...rest.slice(0, 2), { noteId: 'good', role: 'judge', event: 'step_done', result: judged }, ...rest.slice(2)];
    assert.match(writeReport('x', logOf(lines)), /The bug is in `jsdom 29\.0\.0`, and gone in `jsdom 31\.0\.1`/);
  });

  test('what went wrong and what was not tested', () => {
    const report = writeReport(
      'x',
      logOf([
        ...noteLines('broke', 'error'),
        ...noteLines('browser', 'cannot_test'),
        ...noteLines('unclear', 'could_not_tell'),
        ...noteLines('mention', 'not_a_workaround'),
        { noteId: 'half', event: 'note_start', result: { repo: 'o/r', path: 'half.js', url: 'https://github.com/a/b/issues/2' } },
        { noteId: 'half', role: 'reader', event: 'wait', result: { reason: 'usage or rate limit' } },
        { noteId: 'half', role: 'reader', event: 'wait_end', result: {} },
        { noteId: 'half', event: 'cut_off', result: 'the hard limit of --stop-at' },
      ]),
    );
    const wrong = section(report, 'What went wrong');
    assert.match(wrong, /`broke\.js`.*why broke/);
    assert.match(wrong, /`half` was cut off: the hard limit/);
    assert.match(wrong, /Waited 1 time: usage or rate limit/);
    const untested = section(report, 'What was not tested');
    assert.match(untested, /Cannot be tested here\n\n- .*why browser/);
    assert.match(untested, /Our probe could not tell\n\n- .*why unclear/);
    assert.match(section(report, 'Verdicts'), /\| `could_not_tell` \| 1 \|/);
    assert.match(untested, /Started, but without a verdict\n\n- `o\/r`, `half\.js`/);
    assert.match(section(report, 'Verdicts'), /\| `cannot_test` \| 1 \|/);
  });

  test('repaired probes are counted separately, and named where they are told', () => {
    const first = { old: [2, 2, 2], current: [2, 2, 2] };
    const repaired = { secondTry: { first, second: first, says: 'I fixed it.' } };
    const report = writeReport(
      'x',
      logOf([
        ...noteLines('good', 'healed', { ...healed, ...repaired }),
        ...noteLines('plain', 'healed', healed),
        ...noteLines('again', 'could_not_tell', repaired),
        ...noteLines('same', 'could_not_tell', { secondTry: { first, second: null, says: 'It needs a server.' } }),
      ]),
    );
    const verdicts = section(report, 'Verdicts');
    assert.match(verdicts, /3 probes could not tell at first and got one try at a repair\. Changed and judged again: 2, of which 1 still could not tell\. Left as it was: 1\./);
    assert.match(verdicts, /\| `healed` \| 2 \| 1 \|/);
    assert.match(verdicts, /\| `could_not_tell` \| 2 \| 1 \|/);
    assert.equal(section(report, 'What is proven').match(/This is after one repair of the probe/g)!.length, 1);
    assert.match(section(report, 'What was not tested'), /`same\.js`.*The one repair changed nothing: It needs a server\./);
  });

  test('a log from before the second try can still be read', () => {
    const report = writeReport('x', logOf(noteLines('was-unclear', 'not_reproduced')));
    assert.doesNotMatch(report, /repair of the probe|got one try/);
    assert.match(report, /\| `not_reproduced` \| 1 \| 0 \|/);
  });

  test('a late result and a retry count as the log ends', () => {
    const waiting = { ...gate, merged: false, says: 'no result', isLate: true };
    const late = logOf([...noteLines('good', 'healed', { ...healed, gate: waiting }), { noteId: 'good', role: 'gatekeeper', event: 'late_result', result: gate }]);
    assert.doesNotMatch(writeReport('x', late), /Look at the open pull request/);
    const retried = logOf([...noteLines('a', 'error'), { noteId: 'a', event: 'retry' }, ...noteLines('a', 'healed', healed)]);
    assert.match(writeReport('x', retried), /^# 1 note got a verdict \(0 errors\) and 1 workaround/);
  });

  test('it has the numbers of the clock', () => {
    const clock = section(writeReport('x', madeUpNight([{ work: 200 }, { sleep: 30 }, { work: 370 }])), 'The clock');
    assert.match(clock, /- gaps: 1, 30 min/);
    assert.match(clock, /- PASS: .* is 6 h 10 min/);
  });
});

test('text from elsewhere cannot become markup', () => {
  const report = writeReport('x', logOf(noteLines('evil', 'error', { reason: 'bad\n# Title <img src=x> [a](b)' })));
  assert.match(report, /bad # Title \\<img src=x\\> \\\[a\\\]\(b\)/);
});

describe('reviews', () => {
  const reviewOf = (noteId: string, result: ReviewResult, reasons: string[], worthChecking: string | null = null): ReadReview => ({
    ...{ time: '2026-12-23T09:00:00.000Z', noteId, result, reasons, commit: null, facts: null, answers: null, worthChecking },
  });
  const lines = logOf([
    ...['fine', 'risky', 'gone', 'new'].flatMap((id) => noteLines(id, 'healed', healed)),
    ...noteLines('bare', 'healed', { ...healed, patch: null }),
  ]);

  test('there is a count of each, and the result and reasons under each patch', () => {
    const reviews = [
      reviewOf('fine', 'ready_to_propose', [], 'Another way? Yes: the <i>other</i> mode. (a.js:1)'),
      reviewOf('risky', 'needs_a_person', ['The patch changes only comments', 'It says <b>\nmore']),
      reviewOf('gone', 'could_not_review', ['the clone failed']),
    ];
    const proven = section(writeReport('x', lines, new Map(reviews.map((review) => [review.noteId, review]))), 'What is proven');
    assert.match(proven, /^\nReviews of the patches: `ready_to_propose` 1, `needs_a_person` 1, `could_not_review` 1\.\n/);
    const about = (id: string) => proven.split(`### Can come off: \`${id}\``)[1]!.split('###')[0]!;
    assert.equal(proven.match(/^A review is made by a model and can be wrong\. \*\*The project's own tests were not run\.\*\*$/gm)!.length, 1);
    assert.match(about('fine'), /\n- Review of the patch: `ready_to_propose`\n- Worth checking: Another way\? Yes: the \\<i\\>other\\<\/i\\> mode\. \(a\.js:1\)\n\n/);
    assert.doesNotMatch(about('risky'), /Worth checking/);
    assert.match(about('risky'), /\n- Review of the patch: `needs_a_person`\n {2}- The patch changes only comments\n {2}- It says \\<b\\> more\n/);
    assert.match(about('gone'), /`could_not_review`\n {2}- the clone failed\n/);
    assert.match(about('new'), /Review of the patch: none yet/);
    assert.doesNotMatch(about('bare'), /Review of the patch/);
  });

  const COUNTS = { before: { passed: 3, failed: 0, skipped: 1 }, after: { passed: 4, failed: 0, skipped: 0 } };
  const check: CheckReport = { kind: 'tests', what: 'the tests in a.test.ts, with jest', status: 'passed', why: null, problems: [], problemCount: 0, counts: COUNTS };
  const lint: CheckReport = { ...check, kind: 'lint', what: 'ESLint on a.js', status: 'not_run', why: 'ESLint <ignores> the file', counts: null };
  const tryOf = (noteId: string, result: TryResult, reasons: string[], checks: CheckReport[] | null): Try => {
    const inputs = { key: 'k', repo: 'o/r', commit: 'c', note: noteId, ours: 'd' };
    const report = checks === null ? null : { ...inputs, problem: null, node: null, installedWith: null, checks };
    return { time: '2026-12-23T10:00:00.000Z', noteId, result, reasons, job: checks === null ? null : 'https://github.com/x', commit: null, ours: null, report };
  };
  const byId = <T extends { noteId: string }>(all: T[]) => new Map(all.map((one) => [one.noteId, one]));

  test('the try is under each patch, with a count of each result and what ran', () => {
    const tries = byId([
      tryOf('fine', 'passed', [], [check, lint]),
      tryOf('risky', 'failed', ['the tests: "it <works>" fails'], [{ ...check, status: 'failed', problems: ['x'], problemCount: 1 }]),
      tryOf('gone', 'could_not_try', ['the install with npm failed'], null),
    ]);
    const report = writeReport('x', lines, null, tries);
    const proven = section(report, 'What is proven');
    assert.match(proven, /^\nTries of the patches in their projects: `passed` 1, `failed` 1, `could_not_try` 1\.\n/);
    const about = (id: string) => proven.split(`### Can come off: \`${id}\``)[1]!.split('###')[0]!;
    const fine = about('fine');
    assert.match(fine, /- Patch: `[^`]+`\.\n- Try in the project: `passed`, on GitHub: https:\/\/github\.com\/x\n {2}- Ran without and with the patch: the tests in /);
    assert.ok(fine.includes('(before: 3 passed, 0 failed, 1 skipped. With the patch: 4 passed, 0 failed, 0 skipped)\n'));
    assert.ok(fine.includes(String.raw`  - Not run: ESLint on a.js: ESLint \<ignores\> the file`));
    assert.match(about('risky'), /- Try in the project: `failed`, on GitHub: \S+\n {2}- the tests: "it \\<works\\>" fails\n {2}- Ran without/);
    assert.match(about('gone'), /- Try in the project: `could_not_try`\n {2}- the install with npm failed\n {2}- So nothing was run in the project that says anything about this patch\n/);
    assert.match(about('new'), /- Try in the project: none yet\. Nothing was run in the project\n/);
    // That sentence stays only where it is still true.
    const notRun = ['fine', 'risky', 'gone', 'new', 'bare'].filter((id) => /The project's own tests were not run/.test(about(id)));
    assert.deepEqual(notRun, ['gone', 'new', 'bare']);
    assert.match(section(report, 'What was not tested'), /Tests of the project were run for 2 patches, on GitHub/);
    assert.match(section(report, 'What needs you'), /Look at the patch for `risky`: something new went wrong/);
    assert.match(section(report, 'What needs you'), /Before you use a patch whose tests were not run, run the project's own tests/);
  });

  test('when only ESLint ran, the tests were still not run', () => {
    const tries = byId([tryOf('good', 'passed', [], [{ ...lint, status: 'passed', why: null }])]);
    const report = writeReport('x', logOf(noteLines('good', 'healed', healed)), null, tries);
    assert.match(report, /- Patch: `[^`]+`\. \*\*The project's own tests were not run\.\*\*\n- Try in the project: `passed`/);
    assert.match(report, /No project's own test suite was run, for any note/);
  });

  test('a check that is undecided does not hide what did run', () => {
    const types: CheckReport = { ...lint, kind: 'types', what: 'the type check', status: 'undecided', why: 'the results differ' };
    const tries = byId([tryOf('good', 'could_not_try', ['the type check: the results differ'], [check, types])]);
    const report = writeReport('x', logOf(noteLines('good', 'healed', healed)), null, tries);
    assert.match(report, /- Ran without and with the patch: the tests in .*\n {2}- Undecided: the type check: the results differ\n/);
    assert.doesNotMatch(report, /nothing was run in the project/);
  });

  test('a patch is ready only when the Reviewer says so and the try did not fail', () => {
    const reviews = byId(['fine', 'risky', 'gone', 'new'].map((id) => reviewOf(id, 'ready_to_propose', [])));
    const tries = byId([tryOf('fine', 'passed', [], [check]), tryOf('risky', 'failed', ['x'], [check]), tryOf('gone', 'could_not_try', ['y'], null)]);
    const results = [...applyTries(reviews, tries).values()].map(({ result }) => result);
    assert.deepEqual(results, ['ready_to_propose', 'needs_a_person', 'ready_to_propose', 'ready_to_propose']);
    // A try that passed does not make up for what the Reviewer said.
    const doubted = byId([reviewOf('fine', 'needs_a_person', ['z'])]);
    assert.deepEqual([...applyTries(doubted, tries).values()], [...doubted.values()]);
    const report = writeReport('x', lines, reviews, tries);
    assert.match(report, /`ready_to_propose` 3, `needs_a_person` 1, `could_not_review` 0/);
    assert.match(report, /`needs_a_person`\n {2}- The patch was tried in the project, and something new went wrong\n/);
    assert.match(report, /A review is made by a model and can be wrong\. The project's own tests were run for 2 of 4 patches\./);
  });

  test('without tries the report stays as it was', () => {
    const reviews = byId([reviewOf('fine', 'ready_to_propose', [])]);
    const report = writeReport('x', lines, reviews);
    assert.doesNotMatch(report, /\btry\b|\btries\b|on GitHub/i);
    // Once about the reviews, and once for each of the five notes.
    assert.equal(report.match(/The project's own tests were not run/g)!.length, 6);
    assert.match(report, /- Before you use a patch, run the project's own tests\. The probes are about the packages, not about the patches\n/);
    assert.match(report, /No project's own test suite was run, for any note\./);
  });

  test('without reviews the report keeps its old sections and says nothing about them', () => {
    const report = writeReport('x', lines);
    const titles = ['What is proven', 'What needs you', 'What went wrong', 'What was not tested', 'The clock', 'Verdicts'];
    assert.deepEqual([...report.matchAll(/^## (.*)$/gm)].map(([, title]) => title), titles);
    assert.doesNotMatch(report, /review/i);
    const one = section(writeReport('x', logOf(noteLines('good', 'healed', healed))), 'What is proven');
    assert.equal(
      one,
      `
### Can come off: \`good\`

- \`o/r\`, \`good.js\`, about https://github.com/a/b/issues/1
- The bug is in \`jsdom 30.1.3\`, and gone in \`jsdom 31.0.1\`, which the project uses (read from pnpm-lock.yaml). Three runs each
- Pull request: https://github.com/phoenix-2203/castoff/pull/3, merged
- Patch: \`runs/x/probes/good/removal.patch\`. **The project's own tests were not run.**

What the Remover said about the patch, unchecked:

\`\`\`\`text
I removed it.
\`\`\`\`
`,
    );
  });
});

test('saveReport builds the same report again from the log and the reviews', () => {
  const root = mkdtempSync(join(tmpdir(), 'castoff-test-'));
  try {
    const lines = logOf(noteLines('good', 'healed', healed));
    mkdirSync(join(root, 'runs/night'), { recursive: true });
    writeFileSync(join(root, 'runs/night/night.jsonl'), lines.map((line) => `${JSON.stringify(line)}\n`).join(''));
    const { file, firstLine } = saveReport(root, 'night');
    assert.equal(firstLine, '# 1 note got a verdict (0 errors) and 1 workaround can come off');
    assert.equal(readFileSync(file, 'utf8'), writeReport('night', lines));

    const log = new ReviewLog(join(realpathSync(root), 'runs/night'));
    log.add({ time: '2026-12-23T09:00:00.000Z', noteId: 'good', result: 'ready_to_propose', reasons: [], commit: null, facts: null, answers: null });
    assert.match(readFileSync(saveReport(root, 'night').file, 'utf8'), /Review of the patch: `ready_to_propose`/);
    const tries = new TryLog(join(realpathSync(root), 'runs/night'));
    tries.add({ time: '2026-12-23T10:00:00.000Z', noteId: 'good', result: 'failed', reasons: ['x'], job: null, commit: null, ours: null, report: null });
    assert.match(readFileSync(saveReport(root, 'night').file, 'utf8'), /Try in the project: `failed`[\s\S]*Review of the patch: `needs_a_person`/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
