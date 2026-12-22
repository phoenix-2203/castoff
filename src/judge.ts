import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { RUNS_PER_VERSION } from './verdict.ts';
import type { VersionPick } from './versions.ts';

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
}

export interface ProbeRun {
  /** Null when the run was killed, such as on a timeout. */
  exitCode: number | null;
  timedOut: boolean;
  /** stdout and stderr together, cut at MAX_OUTPUT characters. */
  output: string;
}

const PROBE_TIMEOUT_MS = 60_000;
const INSTALL_TIMEOUT_MS = 5 * 60_000;
const MAX_OUTPUT = 20_000;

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

/** Runs the probe on the old and the current version. Only that one version differs: the extras stay the same. */
export async function runBothVersions(
  request: Omit<ProbeRequest, 'version'>,
  versions: VersionPick,
  options: ProbeOptions = {},
): Promise<{ old: ProbeRun[]; current: ProbeRun[] }> {
  return {
    old: await runProbe({ ...request, version: versions.old }, options),
    current: await runProbe({ ...request, version: versions.current }, options),
  };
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
    if (!PACKAGE_NAME.test(name)) throw new Error(`not an npm package name: ${name}`);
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

    const specs = Object.entries(dependencies).map(([name, wanted]) => `${name}@${wanted}`);
    await install(dir, home, specs.join(' '), options);

    const runs: ProbeRun[] = [];
    for (let i = 0; i < RUNS_PER_VERSION; i++) {
      runs.push(
        await run(
          process.execPath,
          ['--permission', `--allow-fs-read=${dir}`, '--import', './guard.mjs', 'probe.mjs'],
          { cwd: dir, env: {}, timeoutMs: options.probeTimeoutMs ?? PROBE_TIMEOUT_MS },
        ),
      );
    }
    return runs;
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

async function install(dir: string, home: string, spec: string, options: ProbeOptions): Promise<void> {
  const args = ['install', '--ignore-scripts', '--no-audit', '--no-fund', '--no-update-notifier'];
  if (options.registry !== undefined) args.push(`--registry=${options.registry}`);
  // An empty HOME keeps npm away from the user's ~/.npmrc, which can hold tokens.
  const env = { PATH: process.env['PATH'] ?? '', HOME: home, TMPDIR: home };
  const result = await run('npm', args, {
    cwd: dir,
    env,
    timeoutMs: options.installTimeoutMs ?? INSTALL_TIMEOUT_MS,
  });
  if (result.timedOut) throw new Error(`npm install ${spec} timed out`);
  if (result.exitCode !== 0) {
    throw new Error(`npm install ${spec} exited ${result.exitCode ?? 'without a code'}: ${result.output.trim()}`);
  }
}

function run(
  command: string,
  args: string[],
  { cwd, env, timeoutMs }: { cwd: string; env: Record<string, string>; timeoutMs: number },
): Promise<ProbeRun> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd, env, stdio: ['ignore', 'pipe', 'pipe'] });
    let output = '';
    let timedOut = false;
    const collect = (chunk: string) => {
      output = (output + chunk).slice(0, MAX_OUTPUT);
    };
    child.stdout.setEncoding('utf8').on('data', collect);
    child.stderr.setEncoding('utf8').on('data', collect);

    const timer = setTimeout(() => {
      timedOut = true;
      child.kill('SIGKILL');
    }, timeoutMs);
    child.on('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on('close', (exitCode) => {
      clearTimeout(timer);
      resolve({ exitCode, timedOut, output });
    });
  });
}
