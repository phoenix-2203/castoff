import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { cloneProject } from '../src/clone.ts';
import type { Review } from '../src/review-log.ts';
import { reviewRun } from '../src/review.ts';
import type { ReviewOptions } from '../src/review.ts';
import { installFakes } from './fakes.ts';
import { ANSWERS, BUG_URL, commitAll, createReviewWorld, writeFiles } from './review-fakes.ts';
import type { Files, MadeUpNote, ReviewWorld, ReviewWorldOptions } from './review-fakes.ts';

const CLI = fileURLToPath(new URL('../src/cli.ts', import.meta.url));
const BEFORE = `import buggy from 'buggy';
// remove once fixed: ${BUG_URL}
export const workaround = () => buggy.reset();
export const run = () => buggy.run();
`;
const AFTER = `import buggy from 'buggy';
export const run = () => buggy.run();
`;
const CLEAN: Files = {
  'package.json': JSON.stringify({ dependencies: { buggy: '^2.0.0' } }, null, 2),
  'src/a.ts': BEFORE,
  'src/b.ts': "import { run } from './a.ts';\nrun();\n",
};

let temp: string;
let root: string;
let world: ReviewWorld;
let said: string[];

beforeEach(() => {
  temp = realpathSync(mkdtempSync(join(tmpdir(), 'castoff-test-')));
  root = join(temp, 'project');
  mkdirSync(join(root, 'runs'), { recursive: true });
  makeWorld();
});
afterEach(() => rmSync(temp, { recursive: true, force: true, maxRetries: 5 }));

function makeWorld(options: ReviewWorldOptions = {}): void {
  world = createReviewWorld(join(temp, 'world'), options);
  said = [];
}

const note = (extra: Partial<MadeUpNote> = {}): MadeUpNote => ({ id: 'one', repo: 'o/project', path: 'src/a.ts', after: AFTER, ...extra });
const reviews = (): Review[] =>
  readFileSync(join(root, 'runs/night/review.jsonl'), 'utf8').trimEnd().split('\n').map((line) => JSON.parse(line));

async function review(options: Partial<ReviewOptions> = {}): Promise<Review[]> {
  const { PATH, TMPDIR } = process.env;
  Object.assign(process.env, { PATH: world.path, TMPDIR: temp });
  try {
    await reviewRun({ root, run: 'night', say: (line) => said.push(line), waitMs: 10, ...options });
  } finally {
    process.env['PATH'] = PATH;
    if (TMPDIR === undefined) delete process.env['TMPDIR'];
    else process.env['TMPDIR'] = TMPDIR;
  }
  return reviews();
}

/** Reviews one note of a project with these files. */
async function reviewOne(files: Files, extra: Partial<MadeUpNote> = {}, options: Partial<ReviewOptions> = {}): Promise<Review> {
  const commit = world.addProject('o/project', files);
  world.addRun(root, 'night', [note({ commit, ...extra })]);
  return (await review(options))[0]!;
}

const leftClones = () => readdirSync(temp, { recursive: true, encoding: 'utf8' }).filter((path) => /castoff-work-\w+\/./.test(path));

describe('what plain code finds and decides', () => {
  test('a clean case is ready to propose, and nothing of the clone is left', async () => {
    const { result, reasons, commit, facts, answers } = await reviewOne(CLEAN);
    assert.deepEqual([result, reasons], ['ready_to_propose', []]);
    assert.equal(facts!.commit, commit);
    assert.equal(facts!.patchProblem, null);
    assert.equal(facts!.changesCode, true);
    assert.deepEqual(facts!.takenOut, [{ kind: 'export', name: 'workaround', left: 0, uses: [], more: 0 }]);
    assert.deepEqual(facts!.packageUses, [{ file: 'src/a.ts', line: 1 }]);
    assert.deepEqual(answers, ANSWERS);
    assert.deepEqual(said.slice(-4), ['ready_to_propose: 1', 'needs_a_person: 0', 'could_not_review: 0', 'one: ready_to_propose']);
    assert.deepEqual(leftClones(), []);
    // It asked in ask mode, and installed or ran nothing.
    assert.ok(world.effects().includes('start tirion ask'));
    assert.ok(!world.effects().includes('npm install'));
  });

  test('a removed name that another file uses is found, with file and line', async () => {
    const answer = { answer: 'yes', because: 'It calls the name that is gone.', file: 'src/b.ts', line: 2 };
    makeWorld({ answer: JSON.stringify({ ...ANSWERS, breaksAnotherFile: answer }) });
    const files = {
      ...CLEAN,
      'src/b.ts': "import { workaround } from './a.ts';\nworkaround();\n",
      'lib/other.js': '// workaround in a comment does not count\nconst workaround = 1;\n',
      'lib/View.vue': '<script>\nworkaround();\n</script>\n',
    };
    const { result, reasons, facts } = await reviewOne(files);
    assert.deepEqual(facts!.takenOut[0]!.uses, [
      { file: 'src/b.ts', line: 1, importsIt: true },
      { file: 'src/b.ts', line: 2, importsIt: true },
      { file: 'lib/View.vue', line: 2, importsIt: false },
      { file: 'lib/other.js', line: 2, importsIt: false },
    ]);
    assert.equal(result, 'needs_a_person');
    assert.deepEqual(reasons, ['Would the patch break another file of the project? Yes: It calls the name that is gone. (src/b.ts:2)']);
    assert.match(world.prompts(), /\[BEGIN LINES OF src\/b\.ts \S+\]\n1: import \{ workaround \} from '\.\/a\.ts';\n2: workaround\(\);/);
  });

  test('a removed default export counts for every file that imports this one', async () => {
    const files = { ...CLEAN, 'src/a.ts': `${BEFORE}export default 1;\n`, 'src/deep/c.js': "const a = require('../a');\n" };
    const { facts } = await reviewOne(files);
    const gone = facts!.takenOut.find(({ name }) => name === 'default')!;
    assert.deepEqual(gone.uses.map(({ file, line }) => `${file}:${line}`), ['src/b.ts:1', 'src/deep/c.js:1']);
  });

  test('a supported range that includes versions from before the fix', async () => {
    const answer = { answer: 'yes', because: 'The peer range starts at 1.0.0.', file: 'package.json', line: 3 };
    makeWorld({ answer: JSON.stringify({ ...ANSWERS, supportsOldVersions: answer }) });
    const manifest = { peerDependencies: { buggy: '^1.0.0 || ^2.0.0' }, devDependencies: { buggy: '^2.0.0' }, engines: { buggy: 'latest' } };
    const { result, reasons, facts } = await reviewOne({ ...CLEAN, 'package.json': JSON.stringify(manifest, null, 2) });
    const { supported } = facts!;
    assert.deepEqual(supported.map(({ section, line, allowsOld }) => [section, line, allowsOld]), [
      ['peerDependencies', 3, true],
      ['devDependencies', 6, false],
      ['engines', 9, null],
    ]);
    assert.match(supported[0]!.because, /from 1\.0\.0 to 1\.5\.0/);
    assert.equal(result, 'needs_a_person');
    assert.deepEqual(reasons, ['Does the project still support versions that have the bug? Yes: The peer range starts at 1.0.0. (package.json:3)']);
  });

  test('the lowest and the highest version go by number, whatever order npm has', async () => {
    const manifest = { dependencies: { buggy: '>=2.9.0' }, peerDependencies: { buggy: '>=1.5.0' } };
    const { facts } = await reviewOne({ ...CLEAN, 'package.json': JSON.stringify(manifest, null, 2) });
    assert.deepEqual(facts!.supported.map(({ allowsOld, because }) => [allowsOld, because]), [
      [false, 'every version it allows was published after the fix, from 2.9.0 on'],
      [true, 'it allows versions from before the fix, from 1.5.0 to 1.10.0'],
    ]);
  });

  test('a patch that changes only comments needs a person', async () => {
    const { result, reasons, facts } = await reviewOne(CLEAN, { after: BEFORE.replace(/\/\/.*\n/, '\n') });
    assert.equal(facts!.changesCode, false);
    assert.deepEqual([result, reasons], ['needs_a_person', ['The patch changes only comments']]);
  });

  test('a patch that no longer applies needs a person', async () => {
    const old = world.addProject('o/project', CLEAN);
    world.addRun(root, 'night', [note({ commit: null })]);
    writeFiles(join(temp, 'world/projects/o/project.git'), { 'src/a.ts': 'export const run = 1;\n' });
    const now = commitAll(join(temp, 'world/projects/o/project.git'));
    const [{ result, reasons, commit, facts }] = (await review()) as [Review];
    // Without a commit in the log it is the default branch, and that commit is saved.
    assert.notEqual(now, old);
    assert.equal(commit, now);
    assert.notEqual(facts!.patchProblem, null);
    assert.equal(result, 'needs_a_person');
    assert.match(reasons.join(), new RegExp(`^The patch does not apply to commit ${now.slice(0, 7)}: error: patch failed: src/a\\.ts`));
  });

  test('the commit in the log is used, also when the project has moved on', async () => {
    const commit = world.addProject('o/project', CLEAN);
    world.addRun(root, 'night', [note({ commit })]);
    writeFiles(join(temp, 'world/projects/o/project.git'), { 'src/a.ts': 'export const run = 1;\n' });
    commitAll(join(temp, 'world/projects/o/project.git'));
    const [first] = await review();
    assert.deepEqual([first!.commit, first!.result], [commit, 'ready_to_propose']);
  });

  test('"cannot tell" is never ready', async () => {
    makeWorld({ answer: JSON.stringify({ ...ANSWERS, stillNeeded: { ...ANSWERS['stillNeeded'], answer: 'cannot tell' } }) });
    const { result, reasons } = await reviewOne(CLEAN);
    assert.equal(result, 'needs_a_person');
    assert.match(reasons[0]!, /have another reason for it\? Cannot tell: /);
  });

  test('a use that the probe did not test is only worth checking', async () => {
    makeWorld({ answer: JSON.stringify({ ...ANSWERS, usedInAnotherWay: { ...ANSWERS['usedInAnotherWay'], answer: 'yes' } }) });
    const { result, reasons, answers } = await reviewOne(CLEAN);
    assert.deepEqual([result, reasons, answers!.usedInAnotherWay.answer], ['ready_to_propose', [], 'yes']);
    assert.match(said.at(-1)!, /^one: ready_to_propose \(Worth checking: Does the project use the package in a way that the probe did not test\? Yes: /);
  });

  test('saved reviews count by the rule of today, without asking the model again, and the file stays as it is', async () => {
    const commit = world.addProject('o/project', CLEAN);
    const ids = ['wide', 'unclear', 'both', 'failed', 'comments'];
    const dir = world.addRun(root, 'night', ids.map((id) => note({ id, commit })));
    const facts = { commit, patchProblem: null, changesCode: true, takenOut: [], packageUses: [], morePackageUses: 0, supported: [], notSearched: [] };
    const saved = (noteId: string, result: string, other: object, reasons = ['as it was then']) => ({
      ...{ time: '2026-12-23T09:00:00.000Z', noteId, result, reasons, commit, facts, answers: { ...ANSWERS, ...other } },
    });
    const change = (name: string, answer: string) => ({ [name]: { ...ANSWERS[name], answer } });
    const lines = [
      saved('wide', 'needs_a_person', change('usedInAnotherWay', 'yes')),
      saved('unclear', 'needs_a_person', change('supportsOldVersions', 'cannot tell')),
      saved('both', 'needs_a_person', { ...change('usedInAnotherWay', 'cannot tell'), ...change('breaksAnotherFile', 'yes') }),
      { ...saved('failed', 'could_not_review', {}, ['the clone failed']), facts: null, answers: null },
      { ...saved('comments', 'ready_to_propose', {}, []), facts: { ...facts, changesCode: false } },
    ];
    const text = lines.map((line) => `${JSON.stringify(line)}\n`).join('');
    writeFileSync(join(dir, 'review.jsonl'), text);
    await review();
    assert.deepEqual(said.slice(0, 3), ['ready_to_propose: 1', 'needs_a_person: 3', 'could_not_review: 1']);
    assert.match(said[3]!, /^wide: ready_to_propose \(Worth checking: .* Yes: /);
    assert.match(said[4]!, /^unclear: needs_a_person \(Does the project still support versions that have the bug\? Cannot tell: [^;]*\)$/);
    assert.match(said[5]!, /^both: needs_a_person \(Would the patch break .*; Worth checking: .* Cannot tell: /);
    assert.deepEqual(said.slice(6), ['failed: could_not_review (the clone failed)', 'comments: needs_a_person (The patch changes only comments)']);
    assert.equal(readFileSync(join(dir, 'review.jsonl'), 'utf8'), text);
    assert.deepEqual(world.effects(), []);
  });
});

describe('the clone is only for reading', () => {
  test('a link that leads out of the folder is not followed', async () => {
    writeFiles(join(temp, 'secret'), { 'inner.ts': 'const workaround = "TOP SECRET";\n' });
    const links = { 'src/out.ts': { linkTo: join(temp, 'secret/inner.ts') }, linked: { linkTo: join(temp, 'secret') } };
    const { result, facts } = await reviewOne({ ...CLEAN, ...links });
    assert.equal(result, 'ready_to_propose');
    assert.deepEqual(facts!.takenOut[0]!.uses, []);
    assert.doesNotMatch(world.prompts(), /TOP SECRET/);
  });

  test('a changed file that is itself such a link is not read', async () => {
    writeFiles(join(temp, 'secret'), { 'a.ts': BEFORE });
    world.addProject('o/project', CLEAN);
    world.addRun(root, 'night', [note()]);
    const home = join(temp, 'world/projects/o/project.git');
    rmSync(join(home, 'src/a.ts'));
    symlinkSync(join(temp, 'secret/a.ts'), join(home, 'src/a.ts'));
    commitAll(home);
    const [{ result, reasons }] = (await review()) as [Review];
    assert.equal(result, 'needs_a_person');
    assert.match(reasons[0]!, /src\/a\.ts is not in the project/);
  });

  test('no hook, filter or submodule of the project runs', async () => {
    const planted = join(temp, 'ran');
    const files = {
      ...CLEAN,
      '.gitattributes': '*.bin filter=lfs\n',
      'big.bin': 'version https://git-lfs.github.com/spec/v1\n',
      '.gitmodules': '[submodule "sub"]\n\tpath = sub\n\turl = https://github.com/o/other.git\n',
      'package.json': JSON.stringify({ scripts: { preinstall: `touch ${planted}` }, dependencies: { buggy: '^2.0.0' } }),
    };
    assert.equal((await reviewOne(files)).result, 'ready_to_propose');
    assert.ok(!existsSync(planted));
    assert.equal(world.effects().filter((line) => line === 'git fetch').length, 1);
  });
});

test('a clone that takes too long is ended', async () => {
  const path = installFakes(join(temp, 'slow'), { git: 'setInterval(() => {}, 1000);' });
  const realPath = process.env['PATH'];
  process.env['PATH'] = path;
  try {
    const clone = cloneProject({ repo: 'o/project', commit: null, temp, limitMs: 1000 });
    await assert.rejects(clone, /the clone of o\/project took longer than 1 s/);
  } finally {
    process.env['PATH'] = realPath;
  }
});

describe('when something fails', () => {
  test('a failed clone could not be reviewed, and the next note goes on', async () => {
    world.addProject('o/project', CLEAN);
    world.addProject('o/gone', CLEAN);
    world.addRun(root, 'night', [note({ id: 'gone', repo: 'o/gone' }), note()]);
    rmSync(join(temp, 'world/projects/o/gone.git'), { recursive: true });
    const [gone, one] = await review();
    assert.equal(gone!.result, 'could_not_review');
    assert.match(gone!.reasons[0]!, /git fetch for the clone failed/);
    assert.deepEqual([gone!.commit, gone!.facts, gone!.answers], [null, null, null]);
    assert.equal(one!.result, 'ready_to_propose');
    assert.deepEqual(leftClones(), []);
  });

  for (const [what, answer, message] of [
    ['no JSON', 'It looks fine to me.', /not JSON/],
    ['a question without an answer', JSON.stringify({ ...ANSWERS, stillNeeded: undefined }), /stillNeeded: answer/],
    ['another word than the three', JSON.stringify({ ...ANSWERS, stillNeeded: { ...ANSWERS['stillNeeded'], answer: 'maybe' } }), /stillNeeded: answer/],
    ['no reason', JSON.stringify({ ...ANSWERS, stillNeeded: { ...ANSWERS['stillNeeded'], because: ' ' } }), /stillNeeded: because/],
    ['no place', JSON.stringify({ ...ANSWERS, stillNeeded: { answer: 'no', because: 'Fine.' } }), /stillNeeded: file and line/],
    ['a line that does not exist', JSON.stringify({ ...ANSWERS, stillNeeded: { ...ANSWERS['stillNeeded'], file: 'src/a.ts', line: 99 } }), /there is no src\/a\.ts:99/],
    ['a file that does not exist', JSON.stringify({ ...ANSWERS, stillNeeded: { ...ANSWERS['stillNeeded'], file: 'toString' } }), /there is no toString:1/],
  ] as const) {
    test(`an answer that is not usable: ${what}`, async () => {
      makeWorld({ answer });
      const { result, reasons, facts, answers } = await reviewOne(CLEAN);
      assert.equal(result, 'could_not_review');
      assert.match(reasons[0]!, message);
      assert.notEqual(facts, null);
      assert.equal(answers, null);
    });
  }

  test('a usage limit is waited for, and told on the screen', async () => {
    makeWorld({ tirionFailsOnce: 'You have hit your usage limit' });
    assert.equal((await reviewOne(CLEAN)).result, 'ready_to_propose');
    assert.ok(said.includes('one: waiting (usage or rate limit)'));
    assert.equal(world.effects().filter((line) => line === 'start tirion ask').length, 2);
    assert.equal(world.effects().filter((line) => line === 'git fetch').length, 1);
  });

  test('a note that waits too long in all could not be reviewed', async () => {
    makeWorld({ fetchFails: "fatal: unable to access 'https://github.com/o/project.git/': Could not resolve host: github.com" });
    const { result, reasons } = await reviewOne(CLEAN, {}, { noteWaitMs: 100, waitMs: 60 });
    assert.deepEqual([result, reasons], ['could_not_review', ['the note used up its waiting time']]);
    assert.ok(said.includes('one: waiting (no network)'));
  });

  test('a project with a limit in its name is not waited for', async () => {
    makeWorld({ fetchFails: "remote: Repository not found.\nfatal: repository 'https://github.com/o/express-rate-limit.git/' not found" });
    world.addProject('o/express-rate-limit', CLEAN);
    world.addRun(root, 'night', [note({ repo: 'o/express-rate-limit' })]);
    assert.equal((await review())[0]!.result, 'could_not_review');
    assert.ok(!said.some((line) => line.includes('waiting')));
  });

  test('it stops when the disk is nearly full, and leaves the rest for later', async () => {
    world.addProject('o/project', CLEAN);
    world.addRun(root, 'night', [note()]);
    await assert.rejects(review({ freeBytes: () => 3 * 1024 ** 3 }), /less than 4 GB of free disk \(3\.0 GB\)/);
    assert.ok(!existsSync(join(root, 'runs/night/review.jsonl')));
    assert.equal((await review())[0]!.result, 'ready_to_propose');
  });
});

test('only healed notes with a patch are reviewed, and the night log stays as it is', async () => {
  const commit = world.addProject('o/project', CLEAN);
  const dir = world.addRun(root, 'night', [note({ commit }), note({ id: 'broken', verdict: 'still_broken' }), note({ id: 'bare', hasPatch: false })]);
  const before = readFileSync(join(dir, 'night.jsonl'), 'utf8');
  assert.deepEqual((await review()).map(({ noteId }) => noteId), ['one']);
  assert.equal(readFileSync(join(dir, 'night.jsonl'), 'utf8'), before);
});

test('a run that is not finished is refused', async () => {
  world.addProject('o/project', CLEAN);
  const dir = world.addRun(root, 'night', [note()], { stops: false });
  await assert.rejects(review(), /the run night is not finished/);
  assert.ok(!existsSync(join(dir, 'review.jsonl')));
});

test('kill -9 between two reviews: the second start does only the note that is left', async () => {
  const commit = world.addProject('o/project', CLEAN);
  const dir = world.addRun(root, 'night', [note({ commit }), note({ id: 'two', commit })]);
  const env = { ...process.env, PATH: world.path, TMPDIR: temp };
  const start = () => {
    const child = spawn(process.execPath, [CLI, 'review', 'night'], { cwd: root, env });
    let output = '';
    child.stdout.on('data', (chunk) => (output += chunk));
    child.stderr.on('data', (chunk) => (output += chunk));
    return { child, finished: new Promise<string>((resolve) => child.on('close', () => resolve(output))) };
  };
  const until = async (what: string, ready: () => boolean) => {
    for (let waited = 0; !ready(); waited += 20) {
      if (waited > 30_000) throw new Error(`timed out waiting for ${what}: ${world.effects()}`);
      await sleep(20);
    }
  };
  const asked = () => world.effects().filter((line) => line === 'start tirion ask').length;

  const { child, finished } = start();
  await until('the first review', () => existsSync(join(dir, 'review.jsonl')) && reviews().length === 1);
  writeFileSync(world.holdFile, '');
  await until('the second note', () => asked() === 2);
  child.kill('SIGKILL');
  await finished;
  assert.deepEqual(reviews().map(({ noteId }) => noteId), ['one']);
  // The kill can also cut a line in half.
  appendFileSync(join(dir, 'review.jsonl'), '{"noteId":"tw');
  rmSync(world.holdFile);

  const output = await start().finished;
  assert.match(output, /^two: started\nready_to_propose: 2\nneeds_a_person: 0\ncould_not_review: 0\none: ready_to_propose\ntwo: ready_to_propose\n$/);
  assert.deepEqual(reviews().map(({ noteId }) => noteId), ['one', 'two']);
  assert.equal(asked(), 3);
  assert.deepEqual(leftClones(), []);

  // With nothing left it only tells what there is.
  assert.match(await start().finished, /^ready_to_propose: 2\n/);
  assert.equal(asked(), 3);
});
