// Does Jest load a .png as JavaScript although moduleNameMapper maps it to a stub?
import { EventEmitter } from 'node:events';
import childProcess from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { couldNotTell, sleep } from './probe-kit.mjs';

const self = fs.realpathSync(fileURLToPath(import.meta.url));
const root = path.dirname(self);

// The project from the report. It exists in memory only, as nothing can be written.
const testFile = path.join(root, 'src/components/Container.test.js');
const files = new Map([
  [testFile, Buffer.from(`
    test('imports an image', () => {
      let image;
      try {
        image = require('../assets/images/dribble-logo.png');
      } catch (error) {
        throw new Error('IMPORT FAILED: ' + error);
      }
      if (image !== 'test-file-stub') throw new Error('NOT THE STUB: ' + image);
    });
  `)],
  [path.join(root, 'src/config/fileMock.js'), Buffer.from("module.exports = 'test-file-stub';\n")],
  [
    path.join(root, 'src/assets/images/dribble-logo.png'),
    Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c489', 'hex'),
  ],
]);

// Let Jest see those files: their stats are those of this script, their contents come from the map.
for (const name of ['stat', 'lstat', 'access', 'statSync', 'lstatSync', 'accessSync', 'existsSync']) {
  const real = fs[name];
  fs[name] = (file, ...rest) => real.call(fs, files.has(file) ? self : file, ...rest);
}
const contents = (file, options) => {
  const encoding = typeof options === 'string' ? options : options?.encoding;
  return encoding ? files.get(file).toString(encoding) : Buffer.from(files.get(file));
};
const { readFile, readFileSync, realpathSync } = fs;
fs.readFileSync = (file, options) =>
  files.has(file) ? contents(file, options) : readFileSync(file, options);
fs.readFile = (file, ...rest) => {
  if (!files.has(file)) return readFile(file, ...rest);
  setImmediate(rest[rest.length - 1], null, contents(file, rest[0]));
};
fs.realpathSync = (file, ...rest) => (files.has(file) ? file : realpathSync(file, ...rest));
fs.realpathSync.native = (file, ...rest) =>
  files.has(file) ? file : realpathSync.native(file, ...rest);

// Newer versions of Jest look for files with `readdir`: the folder holds just the files of the map.
const { readdir } = fs;
fs.readdir = (directory, ...rest) => {
  if (directory !== root) return readdir(directory, ...rest);
  const entries = [...files.keys()].map((file) => ({
    name: path.relative(root, file),
    isFile: () => true,
    isDirectory: () => false,
    isSymbolicLink: () => false,
  }));
  setImmediate(rest[rest.length - 1], null, entries);
};

// Older ones start a `find` process, which is answered from the map too. Jest's cache is dropped.
fs.writeFileSync = () => {};
fs.mkdirSync = () => {};
childProcess.spawn = () => {
  const child = new EventEmitter();
  child.stdout = new EventEmitter();
  child.stdout.setEncoding = () => {};
  setImmediate(() => {
    child.stdout.emit('data', [...files.keys()].filter((file) => file.endsWith('.js')).join('\n'));
    child.stdout.emit('close');
    child.emit('exit', 0);
  });
  return child;
};

// Jest exits with 1 on its own when its setup fails. That must not count as the bug.
const realExit = process.exit;
process.exit = (code) => {
  process.exit = realExit;
  couldNotTell(`the process was ended early with code ${code}`);
};

// Loaded only now, so that Jest picks up the functions replaced above.
const jest = await import('jest');
const runCLI = jest.runCLI ?? jest.default?.runCLI;
if (typeof runCLI !== 'function') couldNotTell('jest has no runCLI');

const argv = {
  _: [],
  $0: '',
  runInBand: true,
  watchman: false,
  config: JSON.stringify({
    rootDir: root,
    cacheDirectory: path.join(root, 'no-cache'),
    testEnvironment: 'node',
    testRegex: 'Container\\.test\\.js$',
    transform: {},
    moduleNameMapper: { '\\.(jpg|jpeg|png|svg)$': './src/config/fileMock.js' },
  }),
};

// Old versions report through the callback, newer ones through the promise.
const results = await new Promise((resolve, reject) => {
  Promise.resolve(runCLI(argv, [root], resolve)).then((value) => {
    if (value?.results) resolve(value.results);
  }, reject);
});

await sleep(1500);
process.exit = realExit;

const message = results?.testResults?.[0]?.failureMessage ?? '';
console.log(`tests: ${results?.numTotalTests}, passed: ${results?.numPassedTests}`);
console.log(`failure: ${message || 'none'}`);

if (results?.numTotalTests !== 1) couldNotTell('the test did not run');

if (results.numPassedTests === 1) {
  console.log('BUG ABSENT: the image import gave the mapped stub');
  process.exit(0);
}
if (/IMPORT FAILED: SyntaxError: Invalid or unexpected token/.test(message)) {
  console.log('BUG PRESENT: the mapped image was loaded as JavaScript');
  process.exit(1);
}
// The reported mapping has no <rootDir>, so its stub is looked up next to the importing file.
// A fixed Jest honours the mapping and names it as the problem. It never loads the image.
if (/IMPORT FAILED: /.test(message) && /moduleNameMapper|Could not locate module/.test(message)) {
  console.log('BUG ABSENT: the mapping was honoured and its bad path reported, the image was not loaded');
  process.exit(0);
}
couldNotTell('the import failed in some other way');
