import { execFileSync } from 'node:child_process';
import { appendFileSync, existsSync } from 'node:fs';
import { delimiter, dirname, join } from 'node:path';
import { Machine } from './try-machine.ts';
import { prepareTry, runTry } from './try-patch.ts';

// The two steps of .github/workflows/try-patch.yml that are ours. It only ever runs on a machine that GitHub throws away.

const USER = 'tester';
const HOME = `/home/${USER}`;
const PREPARE_MS = 6 * 60_000;
const RUN_MS = 18 * 60_000;
/** Everyone may write here on GitHub's machines, and our own Node is in it. */
const TOOLS = '/opt/hostedtoolcache';

const { env } = process;
if (env['GITHUB_ACTIONS'] !== 'true' || env['RUNNER_TEMP'] === undefined) throw new Error('this only runs in a job on GitHub');
const own = join(env['RUNNER_TEMP'], 'try');
const sudo = (...args: string[]) => execFileSync('/usr/bin/sudo', ['-n', ...args], { stdio: 'inherit' });
/** The folder of the Node that GitHub set up last. */
const nodeDir = (env['PATH'] ?? '').split(delimiter).find((dir) => existsSync(join(dir, 'node'))) ?? dirname(process.execPath);
const machineFor = (limitMs: number) =>
  new Machine({ user: USER, home: HOME, path: `${nodeDir}:/usr/local/bin:/usr/bin:/bin`, deadline: Date.now() + limitMs });

if (process.argv[2] === 'prepare') {
  // A user without any rights, for all the code of the project.
  sudo('/usr/sbin/useradd', '--create-home', '--shell', '/bin/bash', USER);
  sudo('/bin/chmod', 'go-w', '/opt', TOOLS, join(TOOLS, 'node'));
  sudo('/bin/chmod', '-R', 'go-w', join(TOOLS, 'node'));
  const { TRY_KEY: key, TRY_REPO: repo, TRY_COMMIT: commit, TRY_NOTE: note, TRY_OURS: ours } = env;
  const node = await prepareTry({ key, repo, commit, note, ours }, { machine: machineFor(PREPARE_MS), own });
  // Both are one line of plain text: ours, and one that was checked.
  appendFileSync(env['GITHUB_OUTPUT']!, `our-node=${process.execPath}\nnode=${node ?? '24'}\n`);
} else {
  const node = execFileSync(join(nodeDir, 'node'), ['--version'], { encoding: 'utf8' }).trim();
  await runTry({ machine: machineFor(RUN_MS), own }, node);
}
