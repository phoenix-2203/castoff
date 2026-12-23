import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Note } from '../src/notes.ts';
import { fakeGh, installFakes } from './fakes.ts';
import { createOwnRepo, ownRepoGh } from './own-repo-fake.ts';
import type { SonarPlan } from './own-repo-fake.ts';

export interface FakeWorld {
  /** A PATH with fake tirion, gh and npm. */
  path: string;
  /** What the fakes did, in order: `start <step>` and `done <step>`. */
  effects(): string[];
  /**
   * While this file exists, the named step hangs after it starts. With `nth` only that start of it, counted from 1, so
   * that a test can set the hold before the crew starts and never has to be faster than the crew.
   */
  holdFile(step: string, nth?: number): string;
  /** The same, but the step hangs after its work is done, before it answers. */
  holdAfterFile(step: string, nth?: number): string;
  note(id: string): Note;
}

export interface FakeWorldOptions {
  issue?: object;
  reading?: object;
  probe?: string;
  /** What Tirion makes of a probe that could not tell. Without it, Tirion changes nothing. */
  secondProbe?: string;
  /** What Tirion makes of the probe when SonarQube failed it. */
  repairedProbe?: string;
  wanted?: string;
  /** What SonarQube says about each commit in our own repo. */
  sonar?: SonarPlan;
  /** Whether the login of gh has the right to push to our own repo. It has if not said. */
  mayPush?: boolean;
  /** Versions of `buggy` with the day each came out. 1.0.0 and 2.0.0 if not said. */
  published?: Record<string, string>;
  /** The versions with the bug. Only 1.0.0 if not said. */
  broken?: readonly string[];
  /** Versions that npm cannot install. */
  notInstallable?: readonly string[];
  /** What npm has of any other package: a version, or a list with the Node that each one needs. */
  helper?: unknown;
  /** More of what the project's package.json asks for. */
  alsoWanted?: Record<string, string>;
  /** npm refuses the current version unless it gets --legacy-peer-deps. */
  peerConflict?: boolean;
  /** Fake Tirion fails its first call with this message. */
  tirionFailsOnce?: string;
  /** Fake Tirion fails every call with this message. */
  tirionAlwaysFails?: string;
}

/** Shows the bug of the fake package. */
export const GOOD_PROBE = `import buggy from 'buggy';\nconsole.log('broken', buggy.broken);\nprocess.exit(buggy.broken ? 1 : 0);\n`;
/** Always exits 2. */
export const UNSURE_PROBE = `import { couldNotTell } from './probe-kit.mjs';\ncouldNotTell('the setup failed');\n`;

const URL = 'https://github.com/dep/buggy/issues/7';
export const FILE = 'src/slider.test.js';
export const SOURCE = `one();\n// remove once fixed: ${URL}\nworkaround();\ntwo();\n`;

/**
 * A world where `buggy` 1.0.0 has a bug, 2.0.0 does not, and one project works around it.
 * Each fake writes to a side-effect log, named after the step it serves.
 */
export function createFakeWorld(dir: string, options: FakeWorldOptions = {}): FakeWorld {
  mkdirSync(dir, { recursive: true });
  createOwnRepo(dir, options.sonar ?? ['OK']);
  const effectsFile = join(dir, 'effects.log');
  const holdFile = (step: string, nth?: number) => join(dir, ['hold', step, nth].filter((part) => part !== undefined).join('-'));
  const reading = { link: 'workaround', packageName: 'buggy', extraPackages: [], bug: 'It breaks.', cannotTest: null, ...options.reading };
  const probe = options.probe ?? GOOD_PROBE;
  const issue = {
    title: 'It breaks',
    body: 'Badly.',
    state: 'closed',
    state_reason: 'completed',
    created_at: '2026-01-10T00:00:00Z',
    closed_at: '2026-02-01T00:00:00Z',
    ...options.issue,
  };

  // The note's id is in the prompt or the folder only for some steps, so the log names steps alone.
  const track = `
    import fs from 'node:fs';
    const step = async (name, work) => {
      fs.appendFileSync(${JSON.stringify(effectsFile)}, 'start ' + name + '\\n');
      const nth = fs.readFileSync(${JSON.stringify(effectsFile)}, 'utf8').split('\\n').filter((line) => line === 'start ' + name).length;
      const released = async (hold) => {
        while (fs.existsSync(hold + name) || fs.existsSync(hold + name + '-' + nth)) await new Promise((r) => setTimeout(r, 20));
      };
      await released(${JSON.stringify(join(dir, 'hold-'))});
      await work();
      fs.appendFileSync(${JSON.stringify(effectsFile)}, 'done ' + name + '\\n');
      await released(${JSON.stringify(join(dir, 'hold-after-'))});
    };`;

  const tirion = `${track}
    const args = process.argv.slice(2);
    const prompt = fs.readFileSync(0, 'utf8');
    const alwaysFails = ${JSON.stringify(options.tirionAlwaysFails ?? null)};
    if (alwaysFails !== null) {
      console.log(JSON.stringify({ error: alwaysFails }));
      process.exit(1);
    }
    const failure = ${JSON.stringify(options.tirionFailsOnce ?? null)};
    const failed = ${JSON.stringify(join(dir, 'failed-once'))};
    if (failure !== null && !fs.existsSync(failed)) {
      fs.writeFileSync(failed, '');
      console.log(JSON.stringify({ error: failure }));
      process.exit(1);
    }
    const say = (text) => fs.writeFileSync(args[args.indexOf('--output-last-message') + 1], text);
    if (args[args.indexOf('--mode') + 1] === 'ask') {
      await step('reader', () => say(${JSON.stringify(JSON.stringify(reading))}));
    } else if (prompt.startsWith('Write one file')) {
      await step('prover', () => { fs.writeFileSync('probe.mjs', ${JSON.stringify(probe)}); say('Wrote it.'); });
    } else if (prompt.includes('Fix the setup so the probe can tell')) {
      fs.writeFileSync(${JSON.stringify(join(dir, 'second-try-prompt.txt'))}, prompt);
      const second = ${JSON.stringify(options.secondProbe ?? null)};
      await step('second-try', () => {
        if (second !== null) fs.writeFileSync('probe.mjs', second);
        say(second === null ? 'It cannot be tested this way.' : 'I fixed the setup.');
      });
    } else if (prompt.startsWith('Edit one file, \`probe.mjs\`')) {
      await step('repair', () => { fs.writeFileSync('probe.mjs', ${JSON.stringify(options.repairedProbe ?? `${probe}// repaired
`)}); say('Repaired it.'); });
    } else {
      await step('remover', () => { fs.writeFileSync(${JSON.stringify(FILE)}, 'one();\\ntwo();\\n'); say('Removed it.'); });
    }`;

  const time = options.published ?? { '1.0.0': '2026-01-01T00:00:00Z', '2.0.0': '2026-03-01T00:00:00Z' };
  const npm = `${track}
    if (process.argv[2] === 'view' && process.argv[3] !== 'buggy') {
      console.log(${JSON.stringify(JSON.stringify(options.helper ?? '2.0.0'))});
    } else if (process.argv[2] === 'view') {
      await step('versions', () => console.log(${JSON.stringify(JSON.stringify({ time, versions: Object.keys(time) }))}));
    } else {
      const { buggy } = JSON.parse(fs.readFileSync('package.json', 'utf8')).dependencies;
      if (${options.peerConflict === true} && buggy === '2.0.0' && !process.argv.includes('--legacy-peer-deps')) {
        console.error('npm error code ERESOLVE');
        process.exit(1);
      }
      if (${JSON.stringify(options.notInstallable ?? [])}.includes(buggy)) {
        console.error('npm error code ETARGET');
        process.exit(1);
      }
      await step('install-' + buggy, () => {
        fs.mkdirSync('node_modules/buggy', { recursive: true });
        const isBroken = ${JSON.stringify(options.broken ?? ['1.0.0'])}.includes(buggy);
        fs.writeFileSync('node_modules/buggy/index.js', 'exports.broken = ' + isBroken + ';');
      });
    }`;

  const gh = `${track}
    if (process.argv[2] === 'search') { console.log('[]'); process.exit(0); }
    ${ownRepoGh(dir, options.mayPush ?? true)}
    if (process.argv[3].includes('/issues/')) await step('issue', () => {});
    ${fakeGh({
      'repos/dep/buggy/issues/7': issue,
      'repos/o/project/commits/HEAD': { sha: 'abc' },
      [`repos/o/project/contents/${FILE}?ref=abc`]: SOURCE,
      'repos/o/project/contents/package.json?ref=abc': JSON.stringify({ devDependencies: { ...options.alsoWanted, buggy: options.wanted ?? '2.0.0' } }),
    })}`;

  return {
    path: installFakes(join(dir, 'bin'), { tirion, npm, gh }),
    effects: () => (existsSync(effectsFile) ? readFileSync(effectsFile, 'utf8').trimEnd().split('\n') : []),
    holdFile,
    holdAfterFile: (step, nth) => holdFile(`after-${step}`, nth),
    note: (id) => ({ id, repo: 'o/project', path: FILE, text: 'remove once fixed', url: URL }),
  };
}
