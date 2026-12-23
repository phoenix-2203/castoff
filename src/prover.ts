import { randomInt } from 'node:crypto';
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
  return (await editProbe({ prompt: proverPrompt(subject), before: null, file }, options)).probe;
}

export interface SecondTryJob {
  subject: ProbeSubject;
  /** The probe that could not tell. */
  probe: string;
  /** What run A and run B printed. The caller mixes the order, and never says which version is which. */
  printed: readonly [string, string];
  file: string;
}

/**
 * Gives Tirion one chance to repair a probe that could not tell. Returns the new source, or null when Tirion changed
 * nothing, and what it said.
 */
export async function retryProbe(
  { subject, probe, printed, file }: SecondTryJob,
  options: TirionOptions,
): Promise<{ probe: string | null; answer: string }> {
  const edited = await editProbe({ prompt: secondTryPrompt(subject, probe, printed), before: probe, file }, options);
  return { probe: edited.probe === probe ? null : edited.probe, answer: edited.answer };
}

/** Puts what the two versions printed in random order, without any of these version numbers in it. */
export function mixRuns(
  said: { old: string; current: string },
  versions: readonly string[],
): { runA: 'old' | 'current'; printed: [string, string] } {
  // The longest first, because 1.0.1 is also the start of 1.0.10.
  const longestFirst = [...versions].sort((a, b) => b.length - a.length);
  const hide = (text: string) => longestFirst.reduce((hidden, version) => hidden.replaceAll(version, '[version]'), text);
  const [old, current] = [hide(said.old), hide(said.current)];
  return randomInt(2) === 0 ? { runA: 'old', printed: [old, current] } : { runA: 'current', printed: [current, old] };
}

/** Has Tirion fix what SonarQube found in a probe. Saves it at `file` and returns its new source. */
export async function repairProbe(
  { probe, problems, file }: { probe: string; problems: readonly string[]; file: string },
  options: TirionOptions,
): Promise<string> {
  const { probe: repaired } = await editProbe({ prompt: repairPrompt(problems), before: probe, file }, options);
  if (repaired === probe) throw new Error('Tirion changed nothing in the probe');
  return repaired;
}

async function editProbe(
  { prompt, before, file }: { prompt: string; before: string | null; file: string },
  options: TirionOptions,
): Promise<{ probe: string; answer: string }> {
  const dir = await mkdtemp(join(options.workDir, 'prover-'));
  try {
    await copyProbeKit(dir);
    if (before !== null) await writeFile(join(dir, 'probe.mjs'), before);
    const answer = await editWithTirion(dir, prompt, options);
    const probe = await readFile(join(dir, 'probe.mjs'), 'utf8').catch(() => '');
    if (probe.trim() === '') throw new Error(`Tirion did not write probe.mjs. It said: ${answer}`);
    await saveFile(file, probe);
    return { probe, answer };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

export function repairPrompt(problems: readonly string[]): string {
  return `Edit one file, \`probe.mjs\`, in the current folder. SonarQube failed it. Fix every problem it found:

${DATA_RULE}

${asData('SONARQUBE PROBLEMS', problems.join('\n'))}

- Fix the cause. Never add NOSONAR or any other comment that hides an issue.
- The script must go on showing the same bug in the same way, with the same exit codes and at least the same waiting time.
- For duplicated lines, use what \`probe-kit.mjs\` has instead of repeating it, and shorten the rest.
- Change no other file.`;
}

/** Writes the whole file or nothing, so a kill never leaves half of one. */
export async function saveFile(file: string, text: string): Promise<void> {
  await mkdir(dirname(file), { recursive: true });
  await writeFile(`${file}.tmp`, text);
  await rename(`${file}.tmp`, file);
}

// The versions are left out on purpose: a probe that knows them could check the number instead of the bug.
export function proverPrompt(subject: ProbeSubject): string {
  const { packageName, bug, issue } = subject;
  return `Write one file, \`probe.mjs\`, in the current folder. It is a tiny standalone Node script that shows whether a bug in the npm package \`${packageName}\` is present.

${DATA_RULE}

${asData('BUG', bug)}

${asData('ISSUE', `${issue.title}\n\n${issue.body}`)}

The same script runs against a version that has the bug and against a newer one. ${probeRules(subject)}

The packages are not installed here and you cannot run the script, so write it with care. Change no other file.`;
}

/** It says neither which run was which version, nor which answer would be welcome, so that the repair cannot aim for one. */
export function secondTryPrompt(subject: ProbeSubject, probe: string, [runA, runB]: readonly [string, string]): string {
  const { packageName, bug, issue } = subject;
  return `Edit one file, \`probe.mjs\`, in the current folder. It is a tiny standalone Node script that has to show whether a bug in the npm package \`${packageName}\` is present. It ran against two versions of the package, called run A and run B here, in random order. At least one of the two ended with exit code 2, "could not tell", so the script did not do its job.

${DATA_RULE}

${asData('BUG', bug)}

${asData('ISSUE', `${issue.title}\n\n${issue.body}`)}

${asData('PROBE', probe)}

${asData('RUN A PRINTED', runA || '(nothing)')}

${asData('RUN B PRINTED', runB || '(nothing)')}

Fix the setup so the probe can tell. Keep testing the same behaviour.
- Find out from what was printed why it could not tell, and repair that.
- Do not change what counts as the right or the wrong behaviour, and do not turn a case where the script cannot know into an answer.
- If it cannot be tested this way, say so and change nothing.

${probeRules(subject)}

The packages are not installed here and you cannot run the script. Change no other file. End with one or two sentences: what was wrong, and what you changed or why you changed nothing.`;
}

function probeRules({ packageName, extraPackages }: ProbeSubject): string {
  const packages = [packageName, ...extraPackages].map((name) => `\`${name}\``).join(', ');
  return `Its exit code is the only thing that counts:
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
- Print what it saw with \`console.log\` before it exits.`;
}
