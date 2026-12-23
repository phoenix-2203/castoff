import { copyFile, mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { run } from './process.ts';
import { RUNS_PER_VERSION } from './verdict.ts';
import type { VersionPick } from './versions.ts';
import { commandError } from './waiting.ts';

export interface ProbeRequest {
  packageName: string;
  /** An exact version, never a range. */
  version: string;
  /** More packages the probe needs, each at an exact version. */
  extraPackages?: Readonly<Record<string, string>>;
  /** Source of the probe, an ES module. Exit 0 = bug absent, 1 = bug present, 2 = could not tell. */
  probe: string;
}

export interface ProbeOptions {
  /** Where the fresh folder is made. Defaults to the system temp folder. */
  parentDir?: string;
  /** Defaults to npm's own registry. */
  registry?: string;
  probeTimeoutMs?: number;
  installTimeoutMs?: number;
  /** `normal` if not said. */
  install?: InstallWay;
  signal?: AbortSignal;
}

/** With `legacy-peer-deps`, npm accepts versions that do not allow each other as peers, but adds no missing peers. */
export type InstallWay = 'normal' | 'legacy-peer-deps';

export interface BothRuns {
  old: ProbeRun[];
  current: ProbeRun[];
  /** How both versions were installed. */
  install: InstallWay;
}

export interface ProbeRun {
  /** Null when the run was killed, such as on a timeout. */
  exitCode: number | null;
  timedOut: boolean;
  /** stdout and stderr together. */
  output: string;
}

const PROBE_TIMEOUT_MS = 60_000;
const INSTALL_TIMEOUT_MS = 5 * 60_000;

const PACKAGE_NAME = /^(?:@[a-z0-9~-][a-z0-9._~-]*\/)?[a-z0-9~-][a-z0-9._~-]*$/;
const EXACT_VERSION = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;

// Node exits 0 when a script just ends, which would read as "bug absent", and 1 on an uncaught
// error, which would read as "bug present". Neither proves anything, so both become 2.
const GUARD = `process.exitCode = 2;
process.on('uncaughtException', (error) => {
  console.error(error);
  process.exit(2);
});
`;

/** Puts the shared part of every probe next to one. */
export async function copyProbeKit(dir: string): Promise<void> {
  await copyFile(new URL('probe-kit.mjs', import.meta.url), join(dir, 'probe-kit.mjs'));
}

export function assertPackageName(name: string): void {
  if (!PACKAGE_NAME.test(name)) throw new Error(`not an npm package name: ${name}`);
}

/** The environment for npm. An empty HOME keeps it away from the user's ~/.npmrc, which can hold tokens. */
export function npmEnv(emptyHome: string): Record<string, string> {
  return { PATH: process.env['PATH'] ?? '', HOME: emptyHome, TMPDIR: emptyHome };
}

/** npm could not fit the peer dependencies together. Real projects do use such mixes. */
class PeerConflictError extends Error {}

/** The error code, not the word alone: npm also warns about ERESOLVE when it fails for another reason. */
const PEER_CONFLICT = /^npm (?:error|ERR!) code ERESOLVE\s*$|Cannot read properties of null \(reading 'edgesOut'\)/m;

/**
 * Runs the probe on the old and the current version. Only that one version differs: the extras stay the same, and so
 * does the way of installing. When either has a peer conflict, both are done again with `legacy-peer-deps`.
 */
export async function runBothVersions(
  request: Omit<ProbeRequest, 'version'>,
  versions: VersionPick,
  options: Omit<ProbeOptions, 'install'> = {},
): Promise<BothRuns> {
  const runWith = async (install: InstallWay): Promise<BothRuns> => ({
    old: await runProbe({ ...request, version: versions.old }, { ...options, install }),
    current: await runProbe({ ...request, version: versions.current }, { ...options, install }),
    install,
  });
  try {
    return await runWith('normal');
  } catch (error) {
    if (!(error instanceof PeerConflictError)) throw error;
    return runWith('legacy-peer-deps');
  }
}

/**
 * Installs one package version in a fresh folder and runs the probe three times.
 * Throws when the install fails. The folder is always deleted.
 */
export async function runProbe(request: ProbeRequest, options: ProbeOptions = {}): Promise<ProbeRun[]> {
  const { packageName, version, extraPackages = {}, probe } = request;
  if (Object.hasOwn(extraPackages, packageName)) {
    throw new Error(`${packageName} is the package under test, it cannot also be an extra`);
  }
  const dependencies = { [packageName]: version, ...extraPackages };
  // Names can come from a model. Refuse anything npm could read as a URL, path or range.
  for (const [name, wanted] of Object.entries(dependencies)) {
    assertPackageName(name);
    if (!EXACT_VERSION.test(wanted)) throw new Error(`not an exact version: ${wanted}`);
  }

  // The real path, because --allow-fs-read does not follow the macOS /var link.
  const root = await realpath(await mkdtemp(join(options.parentDir ?? tmpdir(), 'castoff-')));
  try {
    const home = join(root, 'home');
    const dir = join(root, 'probe');
    await mkdir(home);
    await mkdir(dir);
    await writeFile(join(dir, 'package.json'), JSON.stringify({ private: true, dependencies }));
    await writeFile(join(dir, 'guard.mjs'), GUARD);
    await writeFile(join(dir, 'probe.mjs'), probe);
    await copyProbeKit(dir);

    const specs = Object.entries(dependencies).map(([name, wanted]) => `${name}@${wanted}`);
    await install(dir, home, specs.join(' '), options);

    const runs: ProbeRun[] = [];
    for (let i = 0; i < RUNS_PER_VERSION; i++) {
      runs.push(
        await run(
          process.execPath,
          ['--permission', `--allow-fs-read=${dir}`, '--import', './guard.mjs', 'probe.mjs'],
          { cwd: dir, env: {}, timeoutMs: options.probeTimeoutMs ?? PROBE_TIMEOUT_MS, signal: options.signal },
        ),
      );
    }
    return runs;
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

async function install(dir: string, home: string, spec: string, options: ProbeOptions): Promise<void> {
  const flags = options.install === 'legacy-peer-deps' ? ['--legacy-peer-deps'] : [];
  const args = ['install', '--ignore-scripts', ...flags, '--no-audit', '--no-fund', '--no-update-notifier'];
  const command = ['npm install', ...flags, spec].join(' ');
  if (options.registry !== undefined) args.push(`--registry=${options.registry}`);
  const result = await run('npm', args, {
    cwd: dir,
    env: npmEnv(home),
    timeoutMs: options.installTimeoutMs ?? INSTALL_TIMEOUT_MS,
    signal: options.signal,
  });
  if (result.timedOut) throw new Error(`${command} timed out`);
  if (result.exitCode !== 0) {
    const what = `${command} exited ${result.exitCode ?? 'without a code'}`;
    if (PEER_CONFLICT.test(result.output)) throw new PeerConflictError(`${what}: ${result.output.trim()}`);
    throw commandError(what, result.output);
  }
}
