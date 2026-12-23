import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { PAGE_FILE, savePage } from '../src/page.ts';
import { COMMIT, gate, touch, writeRun } from './page-fakes.ts';

const FILTER = new URL('../src/page-filter.js', import.meta.url);
const BLOB = 'https://github.com/phoenix-2203/castoff/blob/main';
let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'castoff-test-'));
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

function make(...runs: string[]): { page: string; numbers: string[] } {
  const numbers = savePage(root, runs);
  return { page: readFileSync(join(root, PAGE_FILE), 'utf8'), numbers };
}
/** From this heading up to the next section. */
const section = (page: string, id: string) => page.split(`<h2 id="${id}">`)[1]!.split('</section>')[0]!;
const hrefs = (html: string) => [...html.matchAll(/href="([^"]*)"/g)].map(([, url]) => url!);

/** A night with every kind of answer, and a recheck that changes two of them. */
function writeNightAndRecheck(): void {
  const passed = { kind: 'tests' as const, what: 'the tests in a.test.ts, with jest', status: 'passed' as const, why: null, problems: [], problemCount: 0 };
  const counts = { before: { passed: 4, failed: 1, skipped: 0 }, after: { passed: 4, failed: 1, skipped: 0 } };
  const report = { key: 'k', repo: 'o/ready', commit: COMMIT, note: 'ready', ours: COMMIT, problem: null, node: null, installedWith: null };
  const lint = { ...passed, kind: 'lint' as const, what: 'ESLint', status: 'not_run' as const, counts: null };
  writeRun(root, 'night', [
    { id: 'ready', verdict: 'healed', repo: 'o/ready', result: { gate: gate(3) }, against: [], tried: { result: 'passed', reasons: [], report: { ...report, checks: [{ ...passed, counts }, lint] } } },
    { id: 'needed', verdict: 'healed', result: { gate: gate(4) }, against: ['It is still needed'] },
    { id: 'breaks', verdict: 'healed', result: { gate: gate(5, { merged: false, says: 'SonarQube failed it (too much of it is repeated)' }) }, against: [], tried: { result: 'failed', reasons: ['ESLint: a new error'] } },
    { id: 'bare', verdict: 'healed', result: { patch: null, remarks: 'no patch: it changed nothing' } },
    { id: 'broken', verdict: 'still_broken' },
    { id: 'old', verdict: 'still_broken' },
    { id: 'unclear', verdict: 'not_reproduced' },
    { id: 'crashed', verdict: 'error', result: { reason: 'npm fell over' } },
    { id: 'browser', verdict: 'cannot_test', result: { reason: 'needs a browser' } },
    { id: 'mention', verdict: 'not_a_workaround' },
  ]);
  writeRun(root, 'later', [
    { id: 'old', verdict: 'update_first', result: { updateTo: '3.1.0' } },
    { id: 'unclear', verdict: 'healed', repo: 'o/later', result: { gate: gate(6) }, against: [], tried: { result: 'could_not_try', reasons: ['the project has no lockfile'] } },
    { id: 'broken', verdict: 'still_broken', result: { newerNotTested: 2 } },
  ]);
}

test('the numbers count every note once, now and after the night, and the page has the same ones', () => {
  writeNightAndRecheck();
  const { page, numbers } = make('night', 'later');
  assert.deepEqual(numbers.slice(1), [
    'notes of the night: 10, in 2 projects',
    'can come off: 5 (4 after the night)',
    'can come off after an update: 1 (0 after the night)',
    'still broken: 1 (2 after the night)',
    'not proven: 1 (2 after the night)',
    'cannot be tested: 1 (1 after the night)',
    'not a workaround: 1 (1 after the night)',
    'all notes: 10',
    'answers that later runs changed: 2',
    'look at these first: 2',
    "don't use this patch yet: 3",
  ]);
  const shown = [...section(page, 'numbers').matchAll(/<strong>(\d+)<\/strong> ([^<]+)<\/a> <span>(\d+) after the night/g)].map(([, now, label, then]) => `${label}: ${now} (${then} after the night)`);
  assert.deepEqual(shown, numbers.slice(2, 8));
  assert.equal(numbers.slice(2, 8).reduce((sum, line) => sum + Number(/: (\d+)/.exec(line)![1]), 0), 10);
  assert.match(section(page, 'numbers'), /^Where the 10 notes stand now<\/h2>\n<p>These differ from the numbers above\. Later rechecks tried more versions and changed 2 answers: <a href="[^"]+\/runs\/later\/night\.jsonl">later<\/a>\.<\/p>\n<ul/);
  assert.equal([...section(page, 'night').matchAll(/<rect class="\w+" x=/g)].length, 10);
  const rows = [...page.matchAll(/<tr data-answer=/g)].length + [...page.matchAll(/<article>/g)].length;
  assert.equal(rows, 10);
});

test('later rechecks are only named when there are any, with the notes that they added', () => {
  writeRun(root, 'night', [{ id: 'one', verdict: 'still_broken' }]);
  writeRun(root, 'later', [{ id: 'one', verdict: 'healed' }, { id: 'new', verdict: 'healed' }]);
  assert.doesNotMatch(make('night').page, /These differ|Later rechecks/);
  assert.match(section(make('night', 'later').page, 'numbers'), /changed 1 answer and added 1 note: <a /);
});

test('the greeting is about the night alone, in the time of Lagos', () => {
  writeNightAndRecheck();
  const { page, numbers } = make('night', 'later');
  assert.equal(numbers[0], 'the night: Wednesday 23 December 2026, 23:30 to 02:55 in Lagos, 3 h 25 min');
  assert.match(page, /<h1>Good morning\.<\/h1>\n<p class="lead">The crew worked from 23:30 to 02:55, Lagos time\. That is 3 h 25 min\. It looked at 10 notes in 2 projects\. Nobody touched it/);
  assert.match(section(page, 'night'), /show the answer it had at 02:55, when the crew stopped\. The hours below are Lagos time\.</);
  assert.match(section(page, 'night'), />00<\/text>\n<text [^>]*>01<\/text>\n<text [^>]*>02<\/text>/);
});

describe('what is said about a healed note', () => {
  test('a ready one names the versions, and what ran and what did not', () => {
    writeNightAndRecheck();
    const first = section(make('night', 'later').page, 'first');
    assert.deepEqual([...first.matchAll(/<h3>(.*?)<\/h3>/g)].map(([, repo]) => repo), ['o/ready', 'o/later']);
    assert.match(first, /The bug is in <b>buggy 1\.0\.0<\/b>\. It is gone in <b>buggy 2\.0\.0<\/b>, which the project uses\./);
    assert.match(first, /Ran with the patch, and passed: the tests in a\.test\.ts, with jest \(4 tests, and 1 that also fails without it\)\. Did not run: ESLint\./);
    assert.match(first, /Its checks could not be tried: the project has no lockfile/);
  });

  test('any other one has its reason', () => {
    writeNightAndRecheck();
    const { page } = make('night', 'later');
    const reasons = [...section(page, 'not-yet').matchAll(/data-label="Why not yet">(.*?)<\/td>/g)].map(([, reason]) => reason);
    assert.deepEqual(reasons, ['It is still needed.', 'A check failed: ESLint: a new error.', 'No patch: it changed nothing.']);
    assert.match(section(page, 'wrong'), /1 error<\/h3>[\s\S]*npm fell over[\s\S]*1 pull request that SonarQube refused<\/h3>[\s\S]*too much of it is repeated[\s\S]*pull\/5"/);
    assert.match(section(page, 'update'), /buggy 2\.0\.0<\/td><td [^>]*>buggy 3\.1\.0</);
    assert.match(section(page, 'rest'), /The version in use still has the bug\. 2 newer versions were not tested, because of the limit\./);
  });
});

test('a file of ours is linked only when it is there', () => {
  writeNightAndRecheck();
  const bare = make('night', 'later').page;
  const ours = (page: string) => hrefs(page).filter((url) => url.startsWith(BLOB));
  const logs = ['night', 'later'].map((run) => `${BLOB}/runs/${run}/night.jsonl`);
  assert.deepEqual([...new Set(ours(bare))].sort((a, b) => a.localeCompare(b)), logs.toReversed());
  assert.doesNotMatch(bare, /AUDIT\.md/);

  // A loose probe of a run is not published, so it is never linked.
  touch(root, 'probes/ready/probe.mjs', 'runs/night/probes/ready/removal.patch', 'runs/night/probes.tar.gz', 'runs/later/probes/old/probe.mjs', 'AUDIT.md');
  const { page } = make('night', 'later');
  const first = hrefs(section(page, 'first')).slice(0, 5);
  assert.deepEqual(first, [
    'https://github.com/dep/buggy/issues/7',
    `https://github.com/o/ready/blob/${COMMIT}/src/ready.ts`,
    `${BLOB}/probes/ready/probe.mjs`,
    `${BLOB}/runs/night/probes/ready/removal.patch`,
    'https://github.com/phoenix-2203/castoff/pull/3',
  ]);
  // The probe of a note that was not merged is in the archive of its run.
  assert.ok(hrefs(section(page, 'wrong')).includes(`${BLOB}/runs/night/probes.tar.gz`));
  assert.ok(!hrefs(page).some((url) => url.includes('runs/later/probes')));
  assert.match(section(page, 'wrong'), /AUDIT\.md">AUDIT\.md<\/a> lists the mistakes we found when we checked the answers by hand/);
});

test('text from strangers comes out harmless, and nothing on the page comes from outside', () => {
  const evil = `"><script>alert('x')</script><img src=x onerror=alert(1)>`;
  const address = 'javascript:alert(1)';
  writeRun(root, 'night', [
    { id: 'one', verdict: 'healed', repo: evil, path: `../${evil}`, url: address, result: { gate: gate(1, { url: address, says: evil, merged: false }), patch: null, remarks: evil } },
    { id: 'two', verdict: 'healed', repo: evil, path: evil, url: address, result: { gate: gate(2, { url: 'https://evil.example/pull/2' }) }, against: [evil], tried: { result: 'failed', reasons: [evil] } },
    { id: 'three', verdict: 'error', repo: evil, path: evil, url: address, result: { reason: evil } },
    { id: 'four', verdict: 'update_first', url: address, result: { updateTo: evil } },
    { id: '../../five', verdict: 'healed', result: { gate: gate(5) }, against: [] },
  ]);
  const { page } = make('night');
  const tags = new Set([...page.matchAll(/<([a-z][a-z0-9]*)/g)].map(([, tag]) => tag));
  assert.ok(!tags.has('img'));
  assert.match(page, /&quot;&gt;&lt;script&gt;alert\(&#39;x&#39;\)&lt;\/script&gt;/);
  for (const url of hrefs(page)) assert.match(url, /^(?:#[a-z]+$|https:\/\/github\.com\/)/);
  assert.doesNotMatch(page, /\s(?:src|style|on\w+)="/);

  const style = /<style>([\s\S]*?)<\/style>/.exec(page)![1]!;
  // The one script is ours.
  const scripts = [...page.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)].map(([, text]) => text!);
  assert.deepEqual(scripts, [readFileSync(FILTER, 'utf8')]);
  const [styleHash, scriptHash] = [style, scripts[0]!].map((text) => createHash('sha256').update(text).digest('base64'));
  const policy = /http-equiv="Content-Security-Policy" content="([^"]*)"/.exec(page)![1]!.replaceAll('&#39;', "'");
  assert.equal(policy, `default-src 'none'; style-src 'sha256-${styleHash}'; script-src 'sha256-${scriptHash}'; base-uri 'none'; form-action 'none'`);
  assert.doesNotMatch(style, /url\(|@import/);
});

test('the filter only hides rows, and is not there without its script', async () => {
  writeNightAndRecheck();
  const rest = section(make('night', 'later').page, 'rest');
  assert.match(rest, /<div id="filter" class="filter" hidden>/);
  assert.doesNotMatch(rest, /<tr[^>]* hidden/);

  const rows = [...rest.matchAll(/<tr data-answer="(\w+)">(.*)<\/tr>/g)].map(([, answer, text]) => ({ dataset: { answer }, textContent: text!.replaceAll(/<[^>]*>/g, ' '), hidden: false }));
  const listeners: (() => void)[] = [];
  const control = () => ({ value: '', textContent: '', hidden: true, addEventListener: (_event: string, listener: () => void) => listeners.push(listener) });
  const controls = { '#search': control(), '#answer': control(), '#shown': control(), '#filter': control() };
  const document = { querySelectorAll: () => rows, querySelector: (name: keyof typeof controls) => controls[name] };
  Object.assign(globalThis, { document });
  try {
    await import(FILTER.href);
  } finally {
    Reflect.deleteProperty(globalThis, 'document');
  }
  const use = (search: string, answer: string) => {
    controls['#search'].value = search;
    controls['#answer'].value = answer;
    for (const listener of listeners) listener();
    return [rows.filter(({ hidden }) => !hidden).map((row) => row.dataset.answer), controls['#shown'].textContent];
  };
  assert.equal(controls['#filter'].hidden, false);
  assert.deepEqual(use('', ''), [['broken', 'unproven', 'untestable', 'other'], '4 of 4 notes']);
  assert.deepEqual(use('', 'broken'), [['broken'], '1 of 4 notes']);
  assert.deepEqual(use(' BROWSER  needs ', ''), [['untestable'], '1 of 4 notes']);
  assert.deepEqual(use('browser', 'broken'), [[], '0 of 4 notes']);
});

test('the same input gives the same bytes', () => {
  writeNightAndRecheck();
  assert.equal(make('night', 'later').page, make('night', 'later').page);
});

test('a night that was not in one go says so', () => {
  writeRun(root, 'night', [{ id: 'one', verdict: 'healed' }, { id: 'two' }], { stops: false });
  const later = ['resume', 'stop'].map((event) => JSON.stringify({ time: '2026-12-23T00:00:00.000Z', noteId: null, role: null, event, result: null }));
  appendFileSync(join(root, 'runs/night/night.jsonl'), later.map((line) => `${line}\n`).join(''));
  const { page } = make('night');
  assert.match(page, /It did not run in one go: it was started again 1 time\./);
  assert.doesNotMatch(page, /Nobody touched it/);
  // The note that was cut off is counted too.
  assert.match(page, /<strong>1<\/strong> no answer/);
});

test('the command takes one run or more, prints the numbers, and refuses a run that is not finished', () => {
  writeNightAndRecheck();
  writeRun(root, 'going', [{ id: 'one' }], { stops: false });
  const cli = fileURLToPath(new URL('../src/cli.ts', import.meta.url));
  const castoff = (...args: string[]) => spawnSync(process.execPath, [cli, 'page', ...args], { cwd: root, encoding: 'utf8' });
  assert.match(castoff().stderr, /Usage:/);
  const refused = castoff('night', 'going');
  assert.deepEqual([refused.status, refused.stderr], [1, 'the run going is not finished\n']);
  assert.ok(!existsSync(join(root, PAGE_FILE)));
  const { status, stdout } = castoff('night', 'later');
  assert.equal(status, 0);
  assert.match(stdout, /^docs\/index\.html\nthe night: .*\n[\s\S]*\ncan come off: 5 \(4 after the night\)\n/);
});
