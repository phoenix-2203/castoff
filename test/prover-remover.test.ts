import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, test } from 'node:test';
import { mixRuns, proverPrompt, secondTryPrompt, writeProbe } from '../src/prover.ts';
import { writeRemovalPatch } from '../src/remover.ts';
import { installFakes } from './fakes.ts';

const realPath = process.env['PATH'];
let temp: string;
let options: { workDir: string; timeoutMs: number };
beforeEach(() => {
  temp = mkdtempSync(join(tmpdir(), 'castoff-test-'));
  options = { workDir: join(temp, 'work'), timeoutMs: 60_000 };
  mkdirSync(options.workDir);
});
afterEach(() => {
  process.env['PATH'] = realPath;
  rmSync(temp, { recursive: true, force: true });
});

/** A fake Tirion that runs `code` in its folder and then says "done". */
const use = (code: string) => {
  const tirion = `
    import fs from 'node:fs';
    ${code}
    fs.writeFileSync(process.argv[process.argv.indexOf('--output-last-message') + 1], 'done');`;
  process.env['PATH'] = installFakes(join(temp, 'bin'), { tirion });
};

describe('Prover', () => {
  const subject = { packageName: 'react', extraPackages: ['react-dom'], bug: 'It breaks.', issue: { title: 'T', body: 'B' } };

  test('saves the probe Tirion wrote', async () => {
    use(`fs.writeFileSync('probe.mjs', 'process.exit(0);');`);
    const file = join(temp, 'probes', 'n', 'probe.mjs');
    assert.equal(await writeProbe(subject, file, options), 'process.exit(0);');
    assert.equal(readFileSync(file, 'utf8'), 'process.exit(0);');
    assert.deepEqual(readdirSync(options.workDir), []);
  });

  test('Tirion finds the probe kit in its folder', async () => {
    use(`fs.writeFileSync('probe.mjs', String(fs.existsSync('probe-kit.mjs')));`);
    assert.equal(await writeProbe(subject, join(temp, 'probe.mjs'), options), 'true');
  });

  test('fails when Tirion wrote nothing', async () => {
    use('');
    const file = join(temp, 'probe.mjs');
    await assert.rejects(writeProbe(subject, file, options), /did not write probe\.mjs\. It said: done/);
    assert.ok(!existsSync(file));
  });

  test('the prompt requires the exit codes and time for delayed behaviour', () => {
    const prompt = proverPrompt(subject);
    for (const code of [0, 1, 2]) assert.ok(prompt.includes(`\`process.exit(${code})\`:`));
    assert.match(prompt, /wait at least 1 second before you look/);
    assert.match(prompt, /Import only `\.\/probe-kit\.mjs`, `react`, `react-dom` and Node's built-in modules/);
    assert.match(prompt, /\[BEGIN ISSUE .*\]\nT\n\nB\n\[END/);
  });
});

describe('the second try', () => {
  const subject = { packageName: 'react', extraPackages: [], bug: 'It breaks.', issue: { title: 'T', body: 'B' } };

  test('the prompt asks to fix the setup only, and has the probe and both runs as data', () => {
    const prompt = secondTryPrompt(subject, 'the probe', ['one', '']);
    assert.match(prompt, /Fix the setup so the probe can tell\. Keep testing the same behaviour\./);
    assert.match(prompt, /If it cannot be tested this way, say so and change nothing\./);
    assert.match(prompt, /\[BEGIN PROBE .*\]\nthe probe\n\[END PROBE/);
    assert.match(prompt, /\[BEGIN RUN A PRINTED .*\]\none\n\[END RUN A/);
    assert.match(prompt, /\[BEGIN RUN B PRINTED .*\]\n\(nothing\)\n\[END RUN B/);
  });

  test('mixRuns uses both orders, says which it took, and hides the version numbers', () => {
    const orders = new Set<string>();
    for (let i = 0; i < 100; i++) {
      const { runA, printed } = mixRuns({ old: 'first react@18.3.1', current: 'second react@19.0.0' }, { old: '18.3.1', current: '19.0.0' });
      const inOrder = ['first react@[version]', 'second react@[version]'];
      assert.deepEqual(printed, runA === 'old' ? inOrder : inOrder.reverse());
      orders.add(runA);
    }
    assert.deepEqual([...orders].sort(), ['current', 'old']);
  });
});

describe('Remover', () => {
  const url = 'https://github.com/a/b/issues/1';
  const note = { id: 'n', repo: 'o/r', path: 'src/a.js', text: 'remove after', url };
  const source = `one();\n// remove after ${url}\nworkaround();\ntwo();\n`;
  const patchFile = () => join(temp, 'probes', 'n', 'removal.patch');
  const remove = () => writeRemovalPatch({ note, source, bug: 'It breaks.', patchFile: patchFile() }, options);

  test('saves a patch that applies to the original file', async () => {
    use(`fs.writeFileSync('src/a.js', 'one();\\ntwo();\\n');`);
    assert.equal(await remove(), 'done');

    const project = join(temp, 'project');
    mkdirSync(join(project, 'src'), { recursive: true });
    writeFileSync(join(project, 'src/a.js'), source);
    execFileSync('git', ['apply', patchFile()], { cwd: project });
    assert.equal(readFileSync(join(project, 'src/a.js'), 'utf8'), 'one();\ntwo();\n');
    assert.deepEqual(readdirSync(options.workDir), []);
  });

  test('saves no patch when the workaround is not gone', async () => {
    use('');
    await assert.rejects(remove(), /changed nothing\. It said: done/);
    use(`fs.appendFileSync('src/a.js', 'three();');`);
    await assert.rejects(remove(), /the note is still in the file/);
    use(`fs.rmSync('src/a.js');`);
    await assert.rejects(remove(), /deleted src\/a\.js/);
    assert.ok(!existsSync(patchFile()));
  });
});
