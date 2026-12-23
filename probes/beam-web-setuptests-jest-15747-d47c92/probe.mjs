// Does Jest's GitHub Actions reporter show the console output of a test file?
// Jest schedules one test file and reports on it with its real reporter. Since no
// test file can be written to disk, this module doubles as the Jest runner (its
// default export) and hands Jest a finished result that holds a console entry.
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {couldNotTell, sleep} from './probe-kit.mjs';

const thisFile = fileURLToPath(import.meta.url);
const rootDir = path.dirname(thisFile);
const testPath = path.join(rootDir, 'a.test.js');
const TITLE = 'probe passing test';
const LOGGED = 'PROBE-CONSOLE-MESSAGE';

export default class InlineRunner {
  async runTests(tests, watcher, onStart, onResult) {
    for (const test of tests) {
      await onStart(test);
      const now = Date.now();
      await onResult(test, {
        testFilePath: test.path,
        // The same shape as the buffer jest-runner collects from console.log calls.
        console: [
          {message: LOGGED, origin: `    at Object.log (${test.path}:2:11)`, type: 'log'},
        ],
        failureMessage: null,
        leaks: false,
        numFailingTests: 0,
        numPassingTests: 1,
        numPendingTests: 0,
        numTodoTests: 0,
        openHandles: [],
        perfStats: {start: now - 5, end: now, runtime: 5, slow: false, loadTestEnvironmentStart: now - 5, loadTestEnvironmentEnd: now - 5, setupFilesStart: now - 5, setupFilesEnd: now - 5},
        skipped: false,
        snapshot: {added: 0, fileDeleted: false, matched: 0, unchecked: 0, uncheckedKeys: [], unmatched: 0, updated: 0},
        testResults: [
          {ancestorTitles: [], duration: 3, failureDetails: [], failureMessages: [], fullName: TITLE, invocations: 1, location: null, numPassingAsserts: 1, retryReasons: [], status: 'passed', title: TITLE},
        ],
      });
    }
  }
}

async function main() {
  // Jest reads this while it loads, so it must be set before the import.
  process.env.GITHUB_ACTIONS = 'true';
  process.env.CI = 'true';
  const jest = await import('jest');
  const createTestScheduler = jest.createTestScheduler ?? jest.default?.createTestScheduler;
  if (typeof createTestScheduler !== 'function') couldNotTell('jest has no createTestScheduler');

  const globalConfig = {
    bail: 0,
    collectCoverage: false,
    detectOpenHandles: false,
    maxWorkers: 1,
    noStackTrace: false,
    notify: false,
    reporters: [['github-actions', {silent: false}]],
    rootDir,
    silent: false,
    updateSnapshot: 'none',
    verbose: false,
    watch: false,
    watchAll: false,
  };
  const config = {
    id: 'probe',
    moduleFileExtensions: ['js'],
    rootDir,
    roots: [rootDir],
    runner: thisFile,
    testMatch: [],
    testPathIgnorePatterns: [],
    testRegex: [],
    transform: [],
    transformIgnorePatterns: [],
  };
  const context = {config, hasteFS: {matchFiles: () => []}};
  const watcher = {isInterrupted: () => false, isWatchMode: () => false, setState() {}};

  // Record everything Jest prints.
  let output = '';
  const streams = [process.stdout, process.stderr];
  const originals = streams.map(stream => stream.write);
  for (const stream of streams) {
    stream.write = (chunk, encoding, callback) => {
      output += typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString();
      const done = typeof encoding === 'function' ? encoding : callback;
      if (done) process.nextTick(done);
      return true;
    };
  }

  let results;
  try {
    const scheduler = await createTestScheduler(globalConfig, {firstRun: true, previousSuccess: true});
    results = await scheduler.scheduleTests([{context, path: testPath}], watcher);
    await sleep(1500);
  } finally {
    streams.forEach((stream, i) => (stream.write = originals[i]));
  }

  console.log(`Jest printed:\n${output}\n--- end of Jest output ---`);

  if (results?.numPassedTests !== 1) couldNotTell('Jest did not record the passing test');
  if (!output.includes('::group::') || !output.includes(TITLE)) {
    couldNotTell('the GitHub Actions reporter did not print the test result');
  }

  if (output.includes(LOGGED)) {
    console.log('Bug absent: the console output is shown with the test results.');
    process.exit(0);
  }
  console.log('Bug present: the test result is shown, but its console output is missing.');
  process.exit(1);
}

// Not a top-level await: Jest imports this module as its runner while main is still running.
main().catch((error) => couldNotTell('the probe failed', error));
