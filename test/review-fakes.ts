import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { installFakes } from './fakes.ts';

/** A made-up project: path to text, or to where a link leads. */
export type Files = Record<string, string | { linkTo: string }>;

export interface MadeUpNote {
  id: string;
  /** `owner/name`. */
  repo: string;
  path: string;
  /** The text of the file after the patch. */
  after: string;
  /** Null for a log that does not have it. */
  commit?: string | null;
  verdict?: string;
  hasPatch?: boolean;
}

export interface ReviewWorldOptions {
  /** What fake Tirion answers. Without it every answer is no. */
  answer?: string;
  /** Fake Tirion fails its first call with this message. */
  tirionFailsOnce?: string;
  /** Fake Tirion fails every call with this message. */
  tirionAlwaysFails?: string;
  /** Fake git fails every fetch with this message. */
  fetchFails?: string;
}

export const BUG_URL = 'https://github.com/dep/buggy/issues/7';
const PROBE = "import buggy from 'buggy';\nprocess.exit(buggy.broken ? 1 : 0);\n";

export const ANSWERS = Object.fromEntries(
  ['breaksAnotherFile', 'supportsOldVersions', 'usedInAnotherWay', 'stillNeeded'].map((name) => [
    name,
    { answer: 'no', because: 'Nothing here speaks against it.', file: 'probe.mjs', line: 1 },
  ]),
);

export interface ReviewWorld {
  /** A PATH with fake tirion, npm and git. */
  path: string;
  /** What the fakes did, in order. */
  effects(): string[];
  /** While this file exists, fake Tirion hangs after it starts for the nth time, counted from 1. */
  holdFile(nth: number): string;
  /** What fake Tirion was asked, all of it. */
  prompts(): string;
  /** Makes a project that can be cloned. Returns its commit. */
  addProject(repo: string, files: Files): string;
  /** Writes a finished run about these notes. */
  addRun(root: string, name: string, notes: readonly MadeUpNote[], options?: { stops?: boolean }): string;
}

/** Every 1.x of `buggy` came before the fix of its bug, and every 2.x after it. */
export function createReviewWorld(dir: string, options: ReviewWorldOptions = {}): ReviewWorld {
  mkdirSync(dir, { recursive: true });
  const [effectsFile, promptsFile, holdFile, failed] = ['effects.log', 'prompts.log', 'hold', 'failed-once'].map((name) => join(dir, name)) as [string, string, string, string];
  const projects = join(dir, 'projects');
  const source = new Map<string, string>();

  const track = `
    import fs from 'node:fs';
    const track = (what) => fs.appendFileSync(${JSON.stringify(effectsFile)}, what + '\\n');`;
  const tirion = `${track}
    const args = process.argv.slice(2);
    fs.appendFileSync(${JSON.stringify(promptsFile)}, fs.readFileSync(0, 'utf8'));
    track('start tirion ' + args[args.indexOf('--mode') + 1]);
    const nth = fs.readFileSync(${JSON.stringify(effectsFile)}, 'utf8').split('\\n').filter((line) => line.startsWith('start tirion ')).length;
    while (fs.existsSync(${JSON.stringify(holdFile)} + '-' + nth)) await new Promise((r) => setTimeout(r, 20));
    const always = ${JSON.stringify(options.tirionAlwaysFails ?? null)};
    const once = ${JSON.stringify(options.tirionFailsOnce ?? null)};
    const failure = always ?? (fs.existsSync(${JSON.stringify(failed)}) ? null : once);
    if (failure !== null) {
      fs.writeFileSync(${JSON.stringify(failed)}, '');
      console.log(JSON.stringify({ error: failure }));
      process.exit(1);
    }
    fs.writeFileSync(args[args.indexOf('--output-last-message') + 1], ${JSON.stringify(options.answer ?? JSON.stringify(ANSWERS))});
    track('done tirion');`;

  const time = {
    ...{ '1.0.0': '2026-01-01T00:00:00Z', '1.5.0': '2026-01-15T00:00:00Z', '2.0.0': '2026-03-01T00:00:00Z' },
    ...{ '1.10.0': '2026-01-20T00:00:00Z', '1.9.0': '2026-01-25T00:00:00Z', '2.10.0': '2026-03-10T00:00:00Z', '2.9.0': '2026-03-20T00:00:00Z' },
  };
  const ranges = {
    ...{ '^2.0.0': ['2.0.0'], '^1.0.0 || ^2.0.0': ['1.0.0', '1.5.0', '2.0.0'] },
    // As npm can list them: not in the order of their numbers.
    ...{ '>=1.5.0': ['1.10.0', '2.0.0', '1.5.0', '1.9.0'], '>=2.9.0': ['2.10.0', '2.9.0'] },
  };
  const npm = `${track}
    const spec = process.argv[3];
    track('npm ' + process.argv[2]);
    const ranges = ${JSON.stringify(ranges)};
    if (spec === 'buggy') console.log(${JSON.stringify(JSON.stringify({ time, versions: Object.keys(time) }))});
    else console.log(JSON.stringify(ranges[spec.slice('buggy@'.length)] ?? '2.0.0'));`;

  // The real git, with the projects of this folder in the place of GitHub.
  const git = `${track}
    import { spawnSync } from 'node:child_process';
    const args = process.argv.slice(2);
    track('git ' + args[0]);
    const failure = ${JSON.stringify(options.fetchFails ?? null)};
    if (failure !== null && args[0] === 'fetch') {
      console.error(failure);
      process.exit(128);
    }
    const local = args.map((arg) => arg.replace('https://github.com/', ${JSON.stringify(`file://${projects}/`)}));
    const env = { ...process.env, ...(args[0] === 'fetch' ? { GIT_ALLOW_PROTOCOL: 'file' } : {}) };
    process.exit(spawnSync('/usr/bin/git', local, { stdio: 'inherit', env }).status ?? 1);`;

  return {
    path: installFakes(join(dir, 'bin'), { tirion, npm, git }),
    effects: () => (existsSync(effectsFile) ? readFileSync(effectsFile, 'utf8').trimEnd().split('\n') : []),
    prompts: () => readFileSync(promptsFile, 'utf8'),
    holdFile: (nth) => `${holdFile}-${nth}`,
    addProject: (repo, files) => {
      const home = join(projects, `${repo}.git`);
      writeFiles(home, files);
      for (const [path, text] of Object.entries(files)) if (typeof text === 'string') source.set(`${repo}/${path}`, text);
      return commitAll(home);
    },
    addRun: (root, name, notes, { stops = true } = {}) => {
      const runDir = join(root, 'runs', name);
      const lines: object[] = [{ event: 'start', result: {} }];
      for (const note of notes) {
        const { id, repo, path, after, verdict = 'healed', hasPatch = true, commit = null } = note;
        const files = join(runDir, 'probes', id);
        writeFiles(files, { 'probe.mjs': PROBE });
        if (hasPatch) writeFileSync(join(files, 'removal.patch'), makePatch(join(dir, 'patches', id), path, source.get(`${repo}/${path}`)!, after));
        const versions = { packageName: 'buggy', versions: { old: '1.5.0', current: '2.0.0' }, extraPackages: {}, currentFrom: { buggy: 'package-lock.json' } };
        const patch = hasPatch ? `runs/${name}/probes/${id}/removal.patch` : null;
        lines.push(
          { noteId: id, event: 'note_start', result: { repo, path, url: BUG_URL } },
          { noteId: id, role: 'historian', event: 'step_done', result: { fixedAt: '2026-02-01T00:00:00Z', ...(commit === null ? {} : { commit }) } },
          { noteId: id, role: 'historian', event: 'step_done', result: versions },
          { noteId: id, role: 'judge', event: 'step_done', result: { said: { old: 'broken true', current: 'broken false' } } },
          { noteId: id, event: 'verdict', result: { verdict, reason: 'made up', patch, remarks: null, gate: null } },
        );
      }
      if (stops) lines.push({ event: 'stop', result: { reason: 'all notes done' } });
      const empty = { time: '2026-12-22T21:00:00.000Z', noteId: null, role: null, result: null };
      writeFiles(runDir, { 'night.jsonl': lines.map((line) => `${JSON.stringify({ ...empty, ...line })}\n`).join('') });
      return runDir;
    },
  };
}

export function writeFiles(dir: string, files: Files): void {
  mkdirSync(dir, { recursive: true });
  for (const [path, text] of Object.entries(files)) {
    const file = join(dir, path);
    mkdirSync(dirname(file), { recursive: true });
    if (typeof text === 'string') writeFileSync(file, text);
    else symlinkSync(text.linkTo, file);
  }
}

function git(cwd: string, ...args: string[]): string {
  const env = { PATH: '/usr/bin:/bin', HOME: cwd, GIT_CONFIG_NOSYSTEM: '1' };
  return execFileSync('/usr/bin/git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], { cwd, env, encoding: 'utf8' });
}

/** Commits everything in the folder, and returns the commit. */
export function commitAll(dir: string): string {
  if (!existsSync(join(dir, '.git'))) git(dir, 'init', '--quiet');
  git(dir, 'add', '--all');
  git(dir, 'commit', '--quiet', '--message', 'made up');
  return git(dir, 'rev-parse', 'HEAD').trim();
}

/** The same kind of patch that the Remover saves. */
export function makePatch(dir: string, path: string, before: string, after: string): string {
  writeFiles(dir, { [join('a', path)]: before, [join('b', path)]: after });
  try {
    return git(dir, 'diff', '--no-index', '--no-prefix', '--', join('a', path), join('b', path));
  } catch (error) {
    // It exits 1 when the files differ.
    return (error as { stdout: string }).stdout;
  }
}
