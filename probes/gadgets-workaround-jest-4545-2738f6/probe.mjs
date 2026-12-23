// Does a Jest test that loads React in the jsdom environment get the
// "React depends on requestAnimationFrame" warning?
import childProcess from 'node:child_process';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import { builtinModules, createRequire } from 'node:module';
import path from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { couldNotTell, sleep } from './probe-kit.mjs';

const self = fs.realpathSync(fileURLToPath(import.meta.url));
const rootDir = path.dirname(self);
const testFile = path.join(rootDir, 'raf-probe.test.js'); // exists in memory only
const MARK = 'RAF BUG SEEN';

const testSource = `
const errors = [];
console.error = (...args) => { errors.push(args.join(' ')); };
const React = require('react');
const ReactDOM = require('react-dom');

test('setup: React renders in jsdom', () => {
  const div = document.createElement('div');
  ReactDOM.render(React.createElement('p', null, 'hello'), div);
  if (div.textContent !== 'hello') throw new Error('React did not render');
});

test('no requestAnimationFrame warning', async () => {
  await new Promise(resolve => setTimeout(resolve, 1500));
  const warnings = errors.filter(text => /requestAnimationFrame/.test(text));
  const type = typeof window.requestAnimationFrame;
  if (warnings.length > 0 || type !== 'function') {
    throw new Error('${MARK}: typeof requestAnimationFrame is ' + type +
      ', warnings: ' + JSON.stringify(warnings));
  }
});
`;

// The probe may not write files or start processes, so before Jest loads:
// serve the test file from memory, drop Jest's cache writes, and answer the
// `find` command that Jest uses to list the project's files.
const readFileSync = fs.readFileSync;
fs.readFileSync = (file, ...rest) =>
  file === testFile ? testSource : readFileSync(file, ...rest);
for (const name of ['stat', 'lstat', 'statSync', 'lstatSync', 'existsSync']) {
  const original = fs[name];
  fs[name] = (file, ...rest) => original(file === testFile ? self : file, ...rest);
}
fs.writeFileSync = () => {};
fs.mkdirSync = () => {};
childProcess.spawn = () => {
  const child = new EventEmitter();
  child.stdout = Readable.from([`${testFile}\n`]);
  setImmediate(() => child.emit('exit', 0));
  return child;
};

// Older Jest versions list Node's built-in modules with process.binding('natives'),
// which is denied here. Only the names are used, so give the public list instead.
const binding = process.binding;
process.binding = (name) =>
  name === 'natives'
    ? Object.fromEntries(builtinModules.map((id) => [id, '']))
    : binding.call(process, name);

process.env.NODE_ENV = 'test'; // as the jest command does; React warns only in development
const jest = createRequire(import.meta.url)('jest');
if (typeof jest.runCLI !== 'function') couldNotTell('jest.runCLI is missing');

// If Jest gives up and exits by itself, that says nothing about the bug.
const exit = process.exit;
process.exit = (code) => {
  process.exit = exit;
  couldNotTell(`Jest exited by itself with code ${code}`);
};
const { results } = await jest.runCLI(
  {
    _: [],
    $0: 'jest',
    cache: false,
    passWithNoTests: true,
    runInBand: true,
    watchman: false,
    config: JSON.stringify({
      rootDir,
      reporters: [],
      testEnvironment: 'jsdom',
      testRegex: 'raf-probe\\.test\\.js$',
      testURL: 'http://localhost/',
      transform: {},
    }),
  },
  [rootDir],
);
process.exit = exit;
await sleep(1000);

const suite = results.testResults[0];
if (!suite) couldNotTell('Jest did not run the test file');
const [setup, check] = suite.testResults;
if (!setup || !check) couldNotTell('the test file did not load', suite.failureMessage);
if (setup.status !== 'passed') couldNotTell('React did not render', setup.failureMessages);

if (check.status === 'passed') {
  console.log('Bug absent: requestAnimationFrame is defined and React did not warn about it.');
  process.exit(0);
}
const failure = check.failureMessages.join('\n');
if (failure.includes(MARK)) {
  console.log(`Bug present: ${failure}`);
  process.exit(1);
}
couldNotTell('the check failed for another reason', failure);
