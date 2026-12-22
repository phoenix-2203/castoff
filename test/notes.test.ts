import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseLink, parseNotes } from '../src/notes.ts';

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

test('reads issue and pull request links', () => {
  assert.deepEqual(parseLink(note.url), { repo: 'jsdom/jsdom', number: 3029 });
  assert.deepEqual(parseLink('https://github.com/vitejs/vite/pull/18103'), { repo: 'vitejs/vite', number: 18103 });
});
