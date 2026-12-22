import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { parseLink, parseNotes, readNotesFile } from '../src/notes.ts';

const note = {
  id: 'mui-slider',
  repo: 'mui/material-ui',
  path: 'packages/mui-material/src/Slider/Slider.test.js',
  text: 'TODO: remove',
  url: 'https://github.com/jsdom/jsdom/issues/3029',
};

test('reads notes', () => {
  assert.deepEqual(parseNotes(JSON.stringify([note])), [note]);
});

test('refuses a bad note and says which field', () => {
  const bad: [string, unknown][] = [
    ['id', '../up'],
    ['id', 'Has Space'],
    ['repo', 'no-slash'],
    ['repo', '../x'],
    ['path', '/etc/passwd'],
    ['path', 'a/../../b'],
    ['text', ' '],
    ['url', 'https://example.com/a/b/issues/1'],
    ['url', undefined],
  ];
  for (const [name, value] of bad) {
    assert.throws(() => parseNotes(JSON.stringify([{ ...note, [name]: value }])), new RegExp(`note 1 has a bad ${name}`));
  }
  assert.throws(() => parseNotes('{}'), /must hold a JSON array/);
  assert.throws(() => parseNotes('[null]'), /note 1 has a bad id/);
  assert.throws(() => parseNotes(JSON.stringify([note, note])), /two notes have the id mui-slider/);
});

test('reads a notes file only when its real path is inside the project folder', (t) => {
  const temp = mkdtempSync(join(tmpdir(), 'castoff-test-'));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  const root = join(temp, 'project');
  for (const dir of ['project', 'project/notes', 'project-2']) mkdirSync(join(temp, dir));
  for (const file of ['project/notes/in.json', 'project-2/out.json']) writeFileSync(join(temp, file), JSON.stringify([note]));
  symlinkSync(join(root, 'notes/in.json'), join(root, 'link-in.json'));
  symlinkSync(join(temp, 'project-2/out.json'), join(root, 'link-out.json'));
  symlinkSync(join(temp, 'project-2'), join(root, 'dir-out'));

  for (const file of ['notes/in.json', 'notes/../notes/in.json', join(root, 'notes/in.json'), 'link-in.json']) {
    assert.deepEqual(readNotesFile(root, file), [note], file);
  }
  for (const file of ['../project-2/out.json', join(temp, 'project-2/out.json'), 'link-out.json', 'dir-out/out.json']) {
    assert.throws(() => readNotesFile(root, file), /must be inside the project folder/, file);
  }
  assert.throws(() => readNotesFile(root, 'missing.json'), { code: 'ENOENT' });
});

test('reads issue and pull request links', () => {
  assert.deepEqual(parseLink(note.url), { repo: 'jsdom/jsdom', number: 3029 });
  assert.deepEqual(parseLink('https://github.com/vitejs/vite/pull/18103'), { repo: 'vitejs/vite', number: 18103 });
});
