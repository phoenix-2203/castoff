import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, mock, test } from 'node:test';
import { commandError, NoteClock, npmError, WaitError } from '../src/waiting.ts';

describe('commandError', () => {
  const reasonOf = (message: string) => {
    const error = commandError('gh api', message);
    return error instanceof WaitError ? error.reason : null;
  };

  test('waits for limits', () => {
    for (const message of [
      'You have hit your usage limit. It resets at 3am.',
      'gh: API rate limit exceeded for user ID 1. (HTTP 403)',
      'gh: You have exceeded a secondary rate limit',
      'npm error code E429',
      'provider error: rate_limit_error',
      'HTTP 429',
    ]) {
      assert.equal(reasonOf(message), 'usage or rate limit', message);
    }
  });

  test('waits for the network', () => {
    for (const message of [
      'npm error code ENOTFOUND',
      'error connecting to api.github.com\ncheck your internet connection or githubstatus.com',
      'connect ECONNREFUSED 127.0.0.1:443',
      "fatal: unable to access 'https://github.com/a/b.git/': Failed to connect to github.com port 443 after 75003 ms",
      'fatal: unable to access: Recv failure: Connection reset by peer',
    ]) {
      assert.equal(reasonOf(message), 'no network', message);
    }
  });

  test('waits for a service that is down', () => {
    assert.equal(reasonOf('gh: Bad Gateway (HTTP 502)'), 'the service is down');
    assert.equal(reasonOf('npm error code E503'), 'the service is down');
    assert.equal(reasonOf('fatal: unable to access: The requested URL returned error: 503'), 'the service is down');
  });

  test('does not wait for anything else', () => {
    for (const message of ['gh: Not Found (HTTP 404)', 'npm error code ETARGET', 'issue 429 is broken', '']) {
      assert.equal(reasonOf(message), null, message);
    }
  });
});

describe('npmError', () => {
  const reasonOf = (output: string) => {
    const error = npmError('npm install', output);
    return error instanceof WaitError ? error.reason : null;
  };

  test('a package with a limit in its name is no limit', () => {
    for (const output of [
      'npm error code ETARGET\nnpm error notarget No matching version found for express-rate-limit@9.9.9.',
      'npm error code E404\nnpm error 404 Not Found - GET https://registry.npmjs.org/@upstash%2fratelimit',
      'npm warn deprecated rate-limit@1.0.0: too many requests to maintain it\nnpm error code ENOENT',
      'npm error Cannot read properties of undefined while adding rate-limiter-flexible@5.0.0',
    ]) {
      assert.equal(reasonOf(output), null, output);
    }
  });

  test('a real limit still is one, also when it hits such a package', () => {
    for (const output of [
      'npm error code E429\nnpm error 429 Too Many Requests - GET https://registry.npmjs.org/express-rate-limit',
      'npm ERR! code E429',
      'npm error 429 Too Many Requests - GET https://registry.npmjs.org/react',
    ]) {
      assert.equal(reasonOf(output), 'usage or rate limit', output);
    }
  });

  test('the network and a service that is down are still waited for', () => {
    assert.equal(reasonOf('npm error code ENOTFOUND\nnpm error network request to express-rate-limit failed'), 'no network');
    assert.equal(reasonOf('npm error code E503'), 'the service is down');
  });
});

describe('NoteClock', () => {
  beforeEach(() => mock.timers.enable({ apis: ['setTimeout', 'Date'] }));
  afterEach(() => mock.timers.reset());

  test('aborts after the working time', () => {
    const clock = new NoteClock(1000);
    clock.start();
    mock.timers.tick(999);
    assert.equal(clock.signal.aborted, false);
    mock.timers.tick(1);
    assert.match(clock.signal.reason.message, /used up its working time/);
  });

  test('adds up several waits, and says that it was waiting', () => {
    const clock = new NoteClock(1000, 'waiting');
    for (let i = 0; i < 3; i++) {
      mock.timers.tick(5000);
      clock.start();
      mock.timers.tick(300);
      clock.stop();
    }
    assert.equal(clock.signal.aborted, false);
    clock.start();
    mock.timers.tick(100);
    assert.equal(clock.signal.reason.message, 'the note used up its waiting time');
  });

  test('does not count the time it is stopped', () => {
    const clock = new NoteClock(1000);
    clock.start();
    mock.timers.tick(600);
    clock.stop();
    mock.timers.tick(100_000);
    clock.start();
    mock.timers.tick(399);
    assert.equal(clock.signal.aborted, false);
    mock.timers.tick(1);
    assert.equal(clock.signal.aborted, true);
  });
});
