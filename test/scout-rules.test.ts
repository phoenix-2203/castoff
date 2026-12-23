import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { findRemovalNotes, guessPackage, isOwnSource, noteId, rankNote } from '../src/scout-rules.ts';

const url = 'https://github.com/dep/buggy/issues/7';
const notesIn = (text: string) => findRemovalNotes(text, 'o/project').map(({ text: comment }) => comment);

describe('findRemovalNotes', () => {
  test('takes comments that say the code can go', () => {
    for (const comment of [
      `TODO: Don't skip once a fix for ${url} is released.`,
      `Workaround for ${url}`,
      `remove when ${url} is fixed`,
      `Disabled until ${url} gets resolved`,
      `TODO: re-enable after ${url}`,
    ]) {
      assert.deepEqual(notesIn(`a();\n  // ${comment}\nb();`), [comment]);
    }
  });

  test('leaves out a plain link, and a link to the project itself', () => {
    assert.deepEqual(notesIn(`// See ${url} for details\na();`), []);
    assert.deepEqual(notesIn('// workaround for https://github.com/O/Project/issues/3'), []);
    assert.deepEqual(notesIn(`const workaround = '${url}';`), []);
  });

  test('reads block comments, JSX comments and comments after code', () => {
    assert.deepEqual(notesIn(`/**\n * Hack.\n * ${url}\n */\na();`), [`Hack.\n${url}`]);
    assert.deepEqual(notesIn(`{/* remove once ${url} is fixed */}`), [`remove once ${url} is fixed`]);
    assert.deepEqual(notesIn(`a(); // temporary, ${url}`), [`temporary, ${url}`]);
  });

  test('stays fast on a line made to be slow', () => {
    // The time this process really worked, because a busy machine can also let it wait.
    const start = process.cpuUsage();
    notesIn(`${'*'.repeat(200_000)}\u2028\n${' /'.repeat(100_000)}\n{/*${'*/'.repeat(100_000)}`);
    assert.ok(process.cpuUsage(start).user < 1_000_000);
  });

  test('gives each link once', () => {
    assert.equal(notesIn(`// workaround for ${url}\na();\n// workaround for ${url}`).length, 1);
  });
});

test('isOwnSource leaves out vendored, built and other files', () => {
  for (const path of ['src/a.ts', 'packages/x/lib/b.test.jsx', 'vite.config.mts']) assert.ok(isOwnSource(path), path);
  for (const path of ['node_modules/a/b.js', 'vendor/a.js', 'packages/x/dist/a.js', 'a.min.js', 'types/a.d.ts', 'README.md', 'a.py']) {
    assert.ok(!isOwnSource(path), path);
  }
});

test('guessPackage names only a package the project asks for', () => {
  const manifests = [{ path: 'package.json', wanted: { jsdom: '31.0.1', '@babel/core': '^8', '@tanstack/react-query': '^6', date: '1' } }];
  assert.equal(guessPackage(manifests, 'jsdom/jsdom'), 'jsdom');
  assert.equal(guessPackage(manifests, 'babel/babel'), '@babel/core');
  assert.equal(guessPackage(manifests, 'golang/go'), null);
  assert.equal(guessPackage(manifests, 'date/date.js'), 'date');
});

test('rankNote puts what is likely testable first', () => {
  const plain = { words: 'focus stays', packageName: 'jsdom', hasFix: true, stars: 100 };
  assert.ok(rankNote(plain) > rankNote({ ...plain, words: 'broken in Safari' }));
  assert.ok(rankNote(plain) > rankNote({ ...plain, packageName: 'next' }));
  assert.ok(rankNote({ ...plain, words: 'broken in Safari' }) > rankNote({ ...plain, hasFix: false }));
});

test('noteId is stable, safe and different for each file', () => {
  const link = { url, linkRepo: 'dep/buggy', number: 7 };
  const id = noteId('o/Project.js', 'src/Slider.test.js', link);
  assert.match(id, /^project-js-slider-test-buggy-7-[0-9a-f]{6}$/);
  assert.equal(noteId('o/Project.js', 'src/Slider.test.js', link), id);
  assert.notEqual(noteId('o/Project.js', 'lib/Slider.test.js', link), id);
  assert.ok(noteId('o/' + 'x'.repeat(99), `${'y'.repeat(99)}.ts`, { ...link, linkRepo: `d/${'z'.repeat(99)}` }).length <= 80);
});
