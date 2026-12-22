import { mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { copyProbeKit } from './judge.ts';
import { asData, DATA_RULE, editWithTirion } from './tirion.ts';
import type { TirionOptions } from './tirion.ts';

export interface ProbeSubject {
  packageName: string;
  extraPackages: readonly string[];
  bug: string;
  issue: { title: string; body: string };
}

/** Has Tirion write the probe in a fresh folder, saves it at `file`, and returns its source. */
export async function writeProbe(
  subject: ProbeSubject,
  file: string,
  options: TirionOptions,
): Promise<string> {
  const dir = await mkdtemp(join(options.workDir, 'prover-'));
  try {
    await copyProbeKit(dir);
    const answer = await editWithTirion(dir, proverPrompt(subject), options);
    const probe = await readFile(join(dir, 'probe.mjs'), 'utf8').catch(() => '');
    if (probe.trim() === '') throw new Error(`Tirion did not write probe.mjs. It said: ${answer}`);
    await saveFile(file, probe);
    return probe;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/** Writes the whole file or nothing, so a kill never leaves half of one. */
export async function saveFile(file: string, text: string): Promise<void> {
  await mkdir(dirname(file), { recursive: true });
  await writeFile(`${file}.tmp`, text);
  await rename(`${file}.tmp`, file);
}

// The versions are left out on purpose: a probe that knows them could check the number instead of the bug.
export function proverPrompt({ packageName, extraPackages, bug, issue }: ProbeSubject): string {
  const packages = [packageName, ...extraPackages].map((name) => `\`${name}\``).join(', ');
  return `Write one file, \`probe.mjs\`, in the current folder. It is a tiny standalone Node script that shows whether a bug in the npm package \`${packageName}\` is present.

${DATA_RULE}

${asData('BUG', bug)}

${asData('ISSUE', `${issue.title}\n\n${issue.body}`)}

The same script runs against a version that has the bug and against a newer one. Its exit code is the only thing that counts:
- \`process.exit(0)\`: the bug is absent. The right behaviour was seen.
- \`process.exit(1)\`: the bug is present. The wrong behaviour described above was seen.
- \`process.exit(2)\`: could not tell, such as when the setup before the bug did not work.

\`probe-kit.mjs\` is already in this folder, and will be next to the script when it runs. Import what you need from it, and never write your own version:
- \`couldNotTell(reason, error?)\` prints the reason and calls \`process.exit(2)\`.
- \`sleep(ms)\` returns a promise.
- Importing it also starts a watchdog that exits 2 when the script hangs. A crash or an unhandled rejection already counts as exit 2, so do not add handlers or a try/catch for that.

Rules:
- End every path with an explicit \`process.exit(0)\`, \`process.exit(1)\` or \`couldNotTell(...)\`.
- First check that the setup works, and call \`couldNotTell\` when it does not.
- Allow time for delayed behaviour. A fix can take effect a moment later, so after the action that triggers the bug, wait at least 1 second before you look at the result and decide, with \`sleep\`. Never decide right after the action.
- Keep it short: only the code that shows this one bug.
- Test the behaviour itself. Never read a version number, a package.json or the package's source code.
- Use ES module syntax. Import only \`./probe-kit.mjs\`, ${packages} and Node's built-in modules.
- It runs without a browser, cannot write files or start processes, and must end within 20 seconds.
- Print what it saw with \`console.log\` before it exits.

The packages are not installed here and you cannot run the script, so write it with care. Change no other file.`;
}
