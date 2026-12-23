import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { cloneProject } from './clone.ts';
import { OWN_REPO } from './own-repo.ts';
import { applyPatch, foldersUpFrom } from './patch.ts';
import { runChecks } from './try-checks.ts';
import { findPackageManager, installProject, parseObject } from './try-install.ts';
import { Machine } from './try-machine.ts';
import { lastWords } from './try-outputs.ts';
import { checkInputs, cleanText, TRY_FILE } from './try-report.ts';
import type { TryInputs, TryReport } from './try-report.ts';
import { errorText } from './work.ts';

// Tries one patch of one project, in a job on GitHub. It has two steps, because GitHub sets up the project's own Node
// between them. The job has no packages, so nothing here may need one.

export interface TryPlace {
  machine: Machine;
  /** A folder of the job. The code of the project cannot write in it. */
  own: string;
}

/** What the first step leaves for the second one. */
interface Prepared {
  inputs: TryInputs;
  path: string;
  before: string;
  after: string;
}

const CLONE_MS = 3 * 60_000;
const PREPARED = 'prepared.json';
const projectDir = (machine: Machine) => join(machine.home, 'project');

/** Gets the project and the patch. Returns the Node version that the project asks for, or null when it names none. */
export async function prepareTry(values: Partial<Record<keyof TryInputs, unknown>>, { machine, own }: TryPlace): Promise<string | null> {
  await mkdir(own, { recursive: true });
  let inputs: TryInputs | null = null;
  try {
    inputs = checkInputs(values);
    const { repo, commit, note, ours } = inputs;
    const temp = join(own, 'temp');
    await mkdir(temp, { recursive: true });
    const patch = await (await cloneProject({ repo: OWN_REPO, commit: ours, temp })).read(`probes/${note}/removal.patch`);
    if (patch === null) throw new Error('our own repo does not have this patch at that commit');
    const path = readPatchedPath(patch);
    await getProject(machine, repo, commit);
    const before = await machine.read(join(projectDir(machine), path));
    if (before === null) throw new Error(`${path} is not in the project`);
    const patched = await applyPatch(before, path, patch, temp);
    if ('problem' in patched) throw new Error(`the patch does not apply: ${patched.problem}`);
    await writeFile(join(own, PREPARED), JSON.stringify({ inputs, path, before, after: patched.text } satisfies Prepared));
    return await findNodeVersion(machine, path);
  } catch (error) {
    await writeReport(own, inputs, { problem: cleanText(errorText(error)) });
    return null;
  }
}

/** Installs the project, runs its checks on both sides, and leaves the report. */
export async function runTry({ machine, own }: TryPlace, node: string): Promise<void> {
  const saved = await readFile(join(own, PREPARED), 'utf8').catch(() => null);
  // The first step has already said why.
  if (saved === null) return;
  const { inputs, path, before, after } = JSON.parse(saved) as Prepared;
  const root = projectDir(machine);
  let installedWith: string | null = null;
  try {
    const manager = await findPackageManager(machine, root, path);
    installedWith = [manager.name, manager.version].filter(Boolean).join(' ');
    await installProject(machine, root, manager);
    const use = (side: 'before' | 'after') => machine.write(join(root, path), side === 'before' ? before : after);
    const checks = await runChecks({ machine, root, path, use });
    await writeReport(own, inputs, { node, installedWith, checks });
  } catch (error) {
    await writeReport(own, inputs, { node, installedWith, problem: cleanText(errorText(error)) });
  }
}

/** Without good inputs there is no report: it could not say what it is about. */
async function writeReport(own: string, inputs: TryInputs | null, more: Partial<TryReport>): Promise<void> {
  if (inputs === null) return;
  const report: TryReport = { ...inputs, problem: null, node: null, installedWith: null, checks: [], ...more };
  await writeFile(join(own, TRY_FILE), JSON.stringify(report));
}

/** The Remover changes one file. A patch of ours that names another number of files is not one of its patches. */
function readPatchedPath(patch: string): string {
  const paths = [...patch.matchAll(/^diff --git a\/(.+) b\/(.+)$/gm)].map(([, before, after]) => (before === after ? before! : ''));
  const [path = ''] = paths;
  const isGood = path.split('/').every((part) => !['', '.', '..', '.git'].includes(part));
  if (paths.length !== 1 || !isGood) throw new Error('the patch does not change exactly one file');
  return path;
}

/** One commit without its history, without a login, LFS files and submodules. */
async function getProject(machine: Machine, repo: string, commit: string): Promise<void> {
  const cwd = projectDir(machine);
  const env = { GIT_TERMINAL_PROMPT: '0', GIT_LFS_SKIP_SMUDGE: '1', GIT_CONFIG_NOSYSTEM: '1' };
  const url = `https://github.com/${repo}.git`;
  const steps = [
    ['git', 'init', '--quiet', cwd],
    ['git', '-C', cwd, 'fetch', '--quiet', '--depth=1', '--no-tags', '--no-recurse-submodules', url, commit],
    ['git', '-C', cwd, 'checkout', '--quiet', '--detach', 'FETCH_HEAD'],
  ];
  for (const command of steps) {
    const ended = await machine.run(command, { cwd: machine.home, limitMs: CLONE_MS, env, hasNetwork: true });
    if (ended.exitCode !== 0) throw new Error(`could not get the project: ${ended.timedOut ? 'it took too long' : lastWords(ended)}`);
  }
}

/** From the nearest file that names one. It goes to the action that sets up Node, so only plain versions and ranges count. */
async function findNodeVersion(machine: Machine, path: string): Promise<string | null> {
  const isVersion = (text: unknown): text is string => typeof text === 'string' && /^(?:lts\/[\w*]+|[v\d.xX*^~<>=| -]{1,60})$/.test(text) && /[\d*]/.test(text);
  for (const dir of foldersUpFrom(dirname(path))) {
    const read = (file: string) => machine.read(join(projectDir(machine), dir, file));
    const { volta, engines } = parseObject(await read('package.json')) as Record<string, Record<string, unknown> | undefined>;
    const firstLine = async (file: string) => (await read(file))?.split('\n')[0]!.trim();
    const named = [await firstLine('.nvmrc'), await firstLine('.node-version'), Object(volta).node, Object(engines).node];
    const version = named.find(isVersion);
    if (version !== undefined) return version;
  }
  return null;
}
