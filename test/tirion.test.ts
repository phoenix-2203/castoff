import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, test } from 'node:test';
import { asData, askTirion, editWithTirion } from '../src/tirion.ts';
import { WaitError } from '../src/waiting.ts';
import { installFakes } from './fakes.ts';

const realPath = process.env['PATH'];
let temp: string;
beforeEach(() => {
  temp = realpathSync(mkdtempSync(join(tmpdir(), 'castoff-test-')));
});
afterEach(() => {
  process.env['PATH'] = realPath;
  rmSync(temp, { recursive: true, force: true });
});

/** A fake Tirion that answers with everything it was given. */
const ECHO = `
  import { readFileSync, writeFileSync } from 'node:fs';
  const args = process.argv.slice(2);
  const answer = { args, prompt: readFileSync(0, 'utf8'), cwd: process.cwd(), env: process.env };
  writeFileSync(args[args.indexOf('--output-last-message') + 1], JSON.stringify(answer));
  if (args.includes('build')) writeFileSync('made.txt', 'by tirion');
`;
const fail = (code: number, error: string) =>
  `console.log(JSON.stringify({ outcome: { status: 'failed' }, error: ${JSON.stringify(error)} })); process.exit(${code});`;
const use = (tirion: string) => {
  process.env['PATH'] = installFakes(join(temp, 'bin'), { tirion });
};
const hasPair = (args: string[], name: string, value: string) => args.some((arg, i) => arg === name && args[i + 1] === value);

describe('headless Tirion', () => {
  const callers = {
    ask: (prompt: string) => askTirion(prompt, { workDir: temp, timeoutMs: 90_000 }),
    build: (prompt: string) => {
      mkdirSync(join(temp, 'work'), { recursive: true });
      return editWithTirion(join(temp, 'work'), prompt, { workDir: temp, timeoutMs: 90_000 });
    },
  };

  for (const [mode, call] of Object.entries(callers)) {
    test(`${mode}: always fails on ask, has a timeout and reports result-json`, async () => {
      use(ECHO);
      const { args, prompt } = JSON.parse(await call('@not/a/file, just text'));
      assert.ok(hasPair(args, '--mode', mode));
      assert.ok(hasPair(args, '--prompt-permission-mode', 'fail-on-ask'));
      assert.ok(hasPair(args, '--timeout', '90'));
      assert.ok(hasPair(args, '--format', 'result-json'));
      assert.ok(hasPair(args, '--prompt', '-'));
      assert.equal(prompt, '@not/a/file, just text');
    });

    test(`${mode}: gets HOME, PATH and USER, and none of our tokens`, async (t) => {
      use(ECHO);
      process.env['GITHUB_TOKEN'] = 'secret';
      t.after(() => delete process.env['GITHUB_TOKEN']);
      const { env } = JSON.parse(await call('hi'));
      assert.deepEqual([env.HOME, env.PATH], [process.env['HOME'], process.env['PATH']]);
      assert.equal(env.USER, process.env['USER'] ?? '');
      assert.ok(!JSON.stringify(env).includes('secret'));
    });

    test(`${mode}: a usage limit asks for a wait, another failure says what broke`, async () => {
      use(fail(1, 'You have hit your usage limit'));
      await assert.rejects(call('hi'), WaitError);
      use(fail(1, 'permission denied: needs approval'));
      await assert.rejects(call('hi'), /tirion exited 1: permission denied: needs approval/);
      use('');
      await assert.rejects(call('hi'), /tirion gave no answer/);
    });

    test(`${mode}: stops when the note runs out of time`, async () => {
      use('setInterval(() => {}, 1000);');
      const signal = AbortSignal.timeout(300);
      const options = { workDir: temp, timeoutMs: 90_000, signal };
      const running = mode === 'ask' ? askTirion('hi', options) : editWithTirion(temp, 'hi', options);
      await assert.rejects(running, { name: 'TimeoutError' });
    });
  }

  test('build works in the given folder, without shell or web', async () => {
    use(ECHO);
    const { args, cwd } = JSON.parse(await callers.build('hi'));
    assert.equal(cwd, join(temp, 'work'));
    assert.equal(readFileSync(join(temp, 'work', 'made.txt'), 'utf8'), 'by tirion');
    assert.ok(hasPair(args, '--access', 'workspace') && hasPair(args, '--deny-tool', 'shell') && hasPair(args, '--deny-tool', 'web*'));
  });
});

test('markers around data cannot be guessed by the text inside', () => {
  const [first, second] = [asData('ISSUE', 'x'), asData('ISSUE', 'x')];
  assert.match(first, /^\[BEGIN ISSUE [0-9a-f-]{36}\]\nx\n\[END ISSUE [0-9a-f-]{36}\]$/);
  assert.notEqual(first, second);
});
