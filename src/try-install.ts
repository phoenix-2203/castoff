import { dirname, join } from 'node:path';
import { foldersUpFrom } from './patch.ts';
import { lastWords } from './try-outputs.ts';
import type { Machine } from './try-machine.ts';

// Installs a stranger's project with its own package manager and lockfile, never with install scripts. The job has no
// packages, so nothing here may need one.

type ManagerName = 'npm' | 'pnpm' | 'yarn';

export interface PackageManager {
  name: ManagerName;
  /** Null for npm, which comes with Node. */
  version: string | null;
  /** The folder with the lockfile, from the root of the project. */
  dir: string;
}

/** In the order they count when a folder has several and its package.json names no package manager. */
const LOCKFILES: Record<string, ManagerName | 'bun'> = {
  'pnpm-lock.yaml': 'pnpm',
  'yarn.lock': 'yarn',
  'package-lock.json': 'npm',
  'npm-shrinkwrap.json': 'npm',
  'bun.lock': 'bun',
  'bun.lockb': 'bun',
};

/** The nearest lockfile above the changed file, and the package manager that it belongs to. */
export async function findPackageManager(machine: Machine, root: string, path: string): Promise<PackageManager> {
  for (const dir of foldersUpFrom(dirname(path))) {
    const locks: { name: ManagerName | 'bun'; text: string }[] = [];
    for (const [file, name] of Object.entries(LOCKFILES)) {
      const text = await machine.read(join(root, dir, file));
      if (text !== null) locks.push({ name, text });
    }
    if (locks.length === 0) continue;
    const wanted = readWantedManager(await machine.read(join(root, dir, 'package.json')));
    const { name, text } = locks.find((lock) => lock.name === wanted?.name) ?? locks[0]!;
    if (name === 'bun') throw new Error('the project is installed with bun, which is not supported here');
    if (name === 'npm') return { name, version: null, dir };
    return { name, version: wanted?.name === name ? wanted.version : guessVersion(name, text), dir };
  }
  throw new Error('the project has no lockfile, so it cannot be installed as its people have it');
}

/** The `packageManager` of a package.json, such as `pnpm@10.1.0+sha512.abc`. */
function readWantedManager(manifest: string | null): { name: string; version: string } | null {
  const { packageManager } = parseObject(manifest);
  const [, name, version] = /^(npm|pnpm|yarn|bun)@(\d+\.\d+\.\d+(?:-[\w.-]+)?)(?:\+.*)?$/.exec(String(packageManager)) ?? [];
  return name === undefined ? null : { name, version: version! };
}

export function parseObject(json: string | null): Record<string, unknown> {
  try {
    return Object(JSON.parse(json ?? '{}')) as Record<string, unknown>;
  } catch {
    return {};
  }
}

/** A version that reads this kind of lockfile, when the project names none. */
function guessVersion(name: 'pnpm' | 'yarn', lockfile: string): string {
  if (name === 'yarn') {
    const format = Number(/^__metadata:\n {2}version: (\d+)/m.exec(lockfile)?.[1] ?? 0);
    if (format === 0) return '1.22.22';
    return format >= 8 ? '4.19.0' : '3.8.7';
  }
  // The file can hold two documents. The last one is about the project.
  const format = Number([...lockfile.matchAll(/^lockfileVersion: '?(\d+(?:\.\d+)?)/gm)].at(-1)?.[1] ?? 0);
  if (format >= 9) return '10.34.10';
  if (format >= 6) return '8.15.9';
  return format >= 5.4 ? '7.33.7' : '6.35.1';
}

const MANAGER_MS = 2 * 60_000;
const INSTALL_MS = 8 * 60_000;
const QUIET = ['--ignore-scripts', '--no-audit', '--no-fund'];

/** What installs exactly the versions of the lockfile, and runs no script of the project or of a package. */
export function installCommand({ name, version }: Pick<PackageManager, 'name' | 'version'>): { command: string[]; env: Record<string, string> } {
  if (name === 'npm') return { command: ['npm', 'ci', ...QUIET], env: {} };
  if (name === 'pnpm') {
    // Otherwise pnpm fails because of the scripts that it did not run, or gets another version of itself.
    const flags = ['--config.strict-dep-builds=false', '--config.manage-package-manager-versions=false'];
    return { command: ['pnpm', 'install', '--frozen-lockfile', '--ignore-scripts', ...flags], env: {} };
  }
  if (version!.startsWith('1.')) return { command: ['yarn', 'install', '--frozen-lockfile', '--ignore-scripts', '--non-interactive'], env: {} };
  return { command: ['yarn', 'install', '--immutable', '--mode=skip-build'], env: { YARN_ENABLE_SCRIPTS: 'false', YARN_ENABLE_TELEMETRY: '0' } };
}

/** Gets the package manager from npm at that version, then installs the project. Throws with the reason when it fails. */
export async function installProject(machine: Machine, root: string, manager: PackageManager): Promise<void> {
  const { name, version, dir } = manager;
  if (version !== null) {
    const home = join(machine.home, 'manager');
    const packageName = name === 'yarn' && !version.startsWith('1.') ? '@yarnpkg/cli-dist' : name;
    const command = ['npm', 'install', `--prefix=${home}`, ...QUIET, `${packageName}@${version}`];
    const got = await machine.run(command, { cwd: machine.home, limitMs: MANAGER_MS, hasNetwork: true });
    if (got.exitCode !== 0) throw new Error(`could not get ${name} ${version}: ${lastWords(got)}`);
    machine.addToPath(join(home, 'node_modules/.bin'));
    // Newer versions of pnpm are a program of their own in here, and the usual place has only a stand-in for it.
    const own = join(home, `node_modules/@pnpm/exe.${process.platform}-${process.arch}`);
    if (await machine.isProgram(join(own, 'pnpm'))) machine.addToPath(own);
  }
  const { command, env } = installCommand(manager);
  const result = await machine.run(command, { cwd: join(root, dir), limitMs: INSTALL_MS, env, hasNetwork: true });
  if (result.timedOut) throw new Error(`the install with ${name} took too long`);
  if (result.exitCode !== 0) throw new Error(`the install with ${name} failed: ${lastWords(result)}`);
}
