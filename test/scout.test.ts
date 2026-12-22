import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';
import { NightLog } from '../src/night-log.ts';
import { parseNotes } from '../src/notes.ts';
import { Scout } from '../src/scout.ts';
import type { QueuedNote } from '../src/scout.ts';
import { SCOUT_QUERIES } from '../src/scout-queries.ts';
import { installFakes } from './fakes.ts';

const realPath = process.env['PATH'];
let temp: string;
let log: NightLog;
beforeEach(() => {
  temp = mkdtempSync(join(tmpdir(), 'castoff-test-'));
  log = NightLog.start(join(temp, 'runs'));
});
afterEach(() => {
  log.stop();
  process.env['PATH'] = realPath;
  rmSync(temp, { recursive: true, force: true });
});

interface FakeFile {
  repo: string;
  path?: string;
  comment?: string;
  wanted?: Record<string, string>;
  isFork?: boolean;
  isArchived?: boolean;
}

const link = (number: number) => `https://github.com/dep/buggy/issues/${number}`;

/** A GitHub where each search finds all the files. Issue 7 is fixed, 8 is open, 9 was not planned. */
function use(files: FakeFile[], { failsOnce = '' } = {}): void {
  const all = files.map((file) => ({ path: 'src/a.ts', comment: `workaround for ${link(7)}`, wanted: { buggy: '2.0.0' }, isFork: false, isArchived: false, ...file }));
  const gh = `
    import fs from 'node:fs';
    const files = ${JSON.stringify(all)};
    const failed = ${JSON.stringify(join(temp, 'failed'))};
    const args = process.argv.slice(2);
    fs.appendFileSync(${JSON.stringify(join(temp, 'calls'))}, args.slice(0, 2).join(' ') + '\\n');
    if (${JSON.stringify(failsOnce)} !== '' && args[0] !== 'search' && args[1] !== 'graphql' && !fs.existsSync(failed)) {
      fs.writeFileSync(failed, '');
      console.error(${JSON.stringify(failsOnce)});
      process.exit(1);
    }
    const print = (value) => process.stdout.write(typeof value === 'string' ? value : JSON.stringify(value));
    if (args[0] === 'search') {
      if (args[2] === 'too common') { console.error('HTTP 503: too many shards failed'); process.exit(1); }
      print(files.map(({ repo, path, comment, isFork }) => ({ path, repository: { nameWithOwner: repo, isFork }, textMatches: [{ fragment: '// ' + comment }] })));
    } else if (args[1] === 'graphql') {
      const { query } = JSON.parse(fs.readFileSync(0, 'utf8'));
      const data = {};
      for (const [, name, repo] of query.matchAll(/(repo\\d+): repository\\(owner: "o", name: "([^"]+)"/g)) {
        const file = files.find((one) => one.repo === 'o/' + repo);
        data[name] = { stargazerCount: 50, isFork: false, isArchived: file.isArchived };
      }
      for (const [, name, number] of query.matchAll(/(issue\\d+): [^{]+{ found: issueOrPullRequest\\(number: (\\d+)/g)) {
        const closed = { title: 'T', state: 'CLOSED', fixedAt: '2026-02-01T00:00:00Z' };
        data[name] = { found: { 7: { ...closed, stateReason: 'COMPLETED' }, 8: { title: 'T', state: 'OPEN', fixedAt: null }, 9: { ...closed, stateReason: 'NOT_PLANNED' } }[number] ?? null };
      }
      print({ data, errors: [{ message: 'one part is missing' }] });
      process.exit(1);
    } else {
      const [, repo, rest] = /^repos\\/(o\\/[^/]+)\\/(.*)$/.exec(args[1]);
      const file = files.find((one) => one.repo === repo);
      if (rest === 'commits/HEAD') print({ sha: 'abc' });
      else if (rest === 'contents/' + file.path + '?ref=abc') print('// ' + file.comment + '\\ncode();');
      else if (rest === 'contents/package.json?ref=abc') print({ devDependencies: file.wanted });
      else { console.error('gh: Not Found (HTTP 404)'); process.exit(1); }
    }`;
  const time = { '1.0.0': '2026-01-01T00:00:00Z', '2.0.0': '2026-03-01T00:00:00Z' };
  const npm = `console.log(${JSON.stringify(JSON.stringify({ time, versions: Object.keys(time) }))})`;
  process.env['PATH'] = installFakes(join(temp, 'bin'), { gh, npm });
}

const createScout = (terms: string[] = ['one']) =>
  new Scout({
    log,
    waitMs: 1,
    stateFile: join(temp, 'scout.json'),
    queries: terms.map((term) => ({ terms: [term], language: 'TypeScript' })),
    searchEveryMs: 0,
  });
/** Does one search and returns the notes it kept. */
async function next(scout: Scout): Promise<QueuedNote[]> {
  let notes: QueuedNote[] = [];
  await scout.next(async (found) => {
    notes = found;
  });
  return notes;
}
const lastSummary = () =>
  readFileSync(log.file, 'utf8').trimEnd().split('\n').map((line) => JSON.parse(line)).findLast(({ event }) => event === 'step_done').result;

test('takes real notes and says why it dropped the rest', async () => {
  use([
    { repo: 'o/good' },
    { repo: 'o/old', comment: `remove once ${link(7)} is fixed`, wanted: { buggy: '1.0.0' } },
    { repo: 'o/open', comment: `workaround for ${link(8)}` },
    { repo: 'o/unplanned', comment: `workaround for ${link(9)}` },
    { repo: 'o/plain', comment: `see ${link(7)}` },
    { repo: 'o/other', wanted: { unrelated: '1.0.0' } },
    { repo: 'o/unread', comment: `hack, ${link(7)}`, wanted: { buggy: 'github:x/y' } },
    { repo: 'o/archived', isArchived: true },
    { repo: 'o/copy' },
    { repo: 'o/fork', isFork: true },
    { repo: 'o/vendored', path: 'vendor/a.ts' },
  ]);
  const scout = createScout();
  const notes = await next(scout);
  assert.deepEqual(notes.map(({ repo, rank }) => [repo, rank]), [['o/good', 11], ['o/old', 1]]);
  assert.deepEqual(parseNotes(JSON.stringify(notes)).map(({ text }) => text), [`workaround for ${link(7)}`, `remove once ${link(7)} is fixed`]);
  assert.deepEqual(lastSummary(), {
    search: 'one (TypeScript)',
    looked: 9,
    found: 2,
    dropped: {
      'bug not fixed': 2,
      'no comment that asks for removal': 1,
      'package not in package.json': 1,
      'current version unknown': 1,
      'fork, archived or gone': 1,
      'copy of another note': 1,
    },
  });
  assert.equal(scout.isDone, true);
});

test('takes at most three notes about one bug', async () => {
  use([1, 2, 3, 4].map((i) => ({ repo: `o/r${i}`, comment: `workaround ${i} for ${link(7)}` })));
  assert.equal((await next(createScout())).length, 3);
  assert.deepEqual(lastSummary().dropped, { 'more than 3 notes about one bug': 1 });
});

test('goes on after a stop without looking at anything twice', async () => {
  use([{ repo: 'o/good' }]);
  const first = createScout(['one', 'two']);
  assert.equal((await next(first)).length, 1);
  writeFileSync(join(temp, 'calls'), '');

  const second = createScout(['one', 'two']);
  assert.equal(second.isDone, false);
  assert.deepEqual(await next(second), []);
  assert.equal(second.isDone, true);
  assert.equal(readFileSync(join(temp, 'calls'), 'utf8'), 'search code\n');
});

test('waits for a rate limit and then finishes the same search', async () => {
  use([{ repo: 'o/good' }], { failsOnce: 'gh: API rate limit exceeded (HTTP 403)' });
  assert.equal((await next(createScout())).length, 1);
  const events = readFileSync(log.file, 'utf8').trimEnd().split('\n').map((line) => JSON.parse(line).event);
  assert.deepEqual(events, ['start', 'step_start', 'held_up', 'wait', 'wait_end', 'step_done']);
});

test('a search that GitHub cannot answer finds nothing, and does not stop the rest', async () => {
  use([{ repo: 'o/good' }]);
  const scout = createScout(['too common', 'two']);
  assert.deepEqual(await next(scout), []);
  assert.equal((await next(scout)).length, 1);
});

test('a stop before the notes are kept does the search again', async () => {
  use([{ repo: 'o/good' }]);
  await assert.rejects(createScout().next(() => Promise.reject(new Error('killed'))), /killed/);
  const again = createScout();
  assert.equal(again.isDone, false);
  assert.equal((await next(again)).length, 1);
});

test('no search is in the list twice', () => {
  assert.equal(new Set(SCOUT_QUERIES.map((query) => JSON.stringify(query))).size, SCOUT_QUERIES.length);
});
