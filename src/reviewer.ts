import { agent } from '@future-agi/omega-core';
import type { OmegaAgent } from '@future-agi/omega-core';
import type { Project } from './clone.ts';
import type { Facts, Place, StillUsed } from './facts.ts';
import { MODEL_ID } from './reader.ts';
import { asData, DATA_RULE, readJsonAnswer } from './tirion.ts';

/** The four questions, by the name that each one has in the answer. */
export const QUESTIONS = {
  breaksAnotherFile: 'Would the patch break another file of the project?',
  supportsOldVersions: 'Does the project still support versions that have the bug?',
  usedInAnotherWay: 'Does the project use the package in a way that the probe did not test?',
  stillNeeded: 'Does the code around the workaround still depend on it, or have another reason for it?',
} as const;

export type Question = keyof typeof QUESTIONS;
export const QUESTION_NAMES = Object.keys(QUESTIONS) as Question[];

export interface Answer extends Place {
  answer: 'yes' | 'no' | 'cannot tell';
  /** One sentence. */
  because: string;
}

export type Answers = Record<Question, Answer>;

/** What the Reviewer is shown about one note. */
export interface ReviewSubject {
  repo: string;
  /** The file with the workaround. */
  path: string;
  /** The issue or pull request the note links to. */
  url: string;
  packageName: string | null;
  versions: { old: string; current: string } | null;
  /** What the current version was read from. */
  currentFrom: string | null;
  /** What the probe printed on each version. Null in logs that do not say. */
  said: { old: string; current: string } | null;
  patch: string;
  probe: string;
}

/** The names under which the Reviewer sees our own two files. */
const PATCH_FILE = 'removal.patch';
const PROBE_FILE = 'probe.mjs';
const LINES_AROUND_USE = 5;
const LINES_AROUND_CHANGE = 80;
const MAX_LINE = 300;
const MAX_LINES = 2000;
const MAX_SENTENCE = 600;

export function createReviewer(): OmegaAgent {
  return agent({
    id: 'reviewer',
    name: 'Reviewer',
    model: MODEL_ID,
    tools: [],
    instructions: `You review a patch that takes a workaround out of a project. A probe has shown that the bug behind the workaround is gone in the version of the package that the project uses now. The probe says nothing about the patch. Whoever wrote the patch saw only the one file it changes. Find out whether something speaks against the patch.

${DATA_RULE}

Everything you need is in this message. Do not open files or use tools.

Answer with one JSON object and nothing else:
{
${QUESTION_NAMES.map((name) => `  "${name}": { "answer": "yes" | "no" | "cannot tell", "because": string, "file": string, "line": number }`).join(',\n')}
}

breaksAnotherFile: ${QUESTIONS.breaksAnotherFile} The facts list what the patch takes out and where other files have the same name. They were found by name only, so look at the lines to see whether they mean the same thing.
supportsOldVersions: ${QUESTIONS.supportsOldVersions} A version range in dependencies or peerDependencies is a promise to the people who use the project. A lockfile only fixes what the project itself installs. devDependencies say what the project is built and tested with.
usedInAnotherWay: ${QUESTIONS.usedInAnotherWay} Such as another mode, entry point or component. Also "yes" when the probe itself takes a different path on the two versions, so that it did not compare the same thing.
stillNeeded: ${QUESTIONS.stillNeeded}

- "no" only when what you see here shows it. When it does not, the answer is "cannot tell". Never guess.
- because: one sentence with the reason.
- file and line: the one place that shows it best, also for "no" and "cannot tell". Use a path and a line number exactly as they are shown here. \`${PROBE_FILE}\` and \`${PATCH_FILE}\` count as files.`,
  });
}

/** Everything the Reviewer gets to see. All of it can hold text from strangers, so all of it is inside markers. */
export async function reviewerPrompt(subject: ReviewSubject, facts: Facts, project: Project): Promise<string> {
  const { path, url, patch, probe, said } = subject;
  const source = await project.read(path);
  const noteLines = source === null ? [] : linesWith(source, url);
  const changed = [...patch.matchAll(/^@@ -(\d+)(?:,(\d+))?/gm)].flatMap(([, start, length = '1']) => [Number(start), Number(start) + Number(length)]);
  const uses = [...facts.takenOut.flatMap((part) => part.uses), ...facts.packageUses, ...facts.supported];
  return [
    asData('FACTS', describeFacts(subject, facts)),
    asData(`NOTE IN ${path}`, source === null || noteLines.length === 0 ? `The link ${url} is not in this file.` : showLines(source, noteLines, LINES_AROUND_USE)),
    asData(`PATCH, ${PATCH_FILE}`, showLines(patch)),
    asData(`PROBE, ${PROBE_FILE}`, showLines(probe)),
    ...(said === null ? [] : [asData('WHAT THE PROBE PRINTED ON THE OLD VERSION', said.old), asData('WHAT THE PROBE PRINTED ON THE CURRENT VERSION', said.current)]),
    ...(source === null ? [] : [asData(`${path} BEFORE THE PATCH`, showLines(source, [...changed, ...noteLines], LINES_AROUND_CHANGE))]),
    ...(await showUses(project, uses.filter(({ file }) => file !== path))),
  ].join('\n\n');
}

function describeFacts(subject: ReviewSubject, facts: Facts): string {
  const { repo, path, url, packageName, versions, currentFrom } = subject;
  const place = ({ file, line }: Place) => `${file}:${line}`;
  const tested = versions === null ? 'not known' : `${versions.old} has the bug, ${versions.current} does not. The project uses ${versions.current}, read from ${currentFrom ?? 'an unknown place'}`;
  const changes = { true: 'yes', false: 'no, only comments', null: 'could not be worked out' }[String(facts.changesCode) as 'true' | 'false' | 'null'];
  return [
    `Project: ${repo} at commit ${facts.commit}`,
    `Changed file: ${path}`,
    `Linked bug: ${url}`,
    `Package: ${packageName ?? 'not known'}`,
    `Versions the probe ran on: ${tested}`,
    `The patch applies to this commit: ${facts.patchProblem === null ? 'yes' : `no, ${facts.patchProblem}`}`,
    `The patch changes code: ${changes}`,
    ...list('Names the patch takes out of the file, and other files that have the same name', facts.takenOut.map(describeTakenOut)),
    ...list(
      'What the project says about versions of the package',
      facts.supported.map((one) => `${place(one)}, ${one.section}: "${one.range}". Allows versions from before the fix: ${yesNo(one.allowsOld)}, ${one.because}`),
    ),
    ...list('Where the project names the package', facts.packageUses.map(place), facts.morePackageUses),
    ...(facts.notSearched.length === 0 ? [] : list('Files that were too large to search', facts.notSearched)),
  ].join('\n');
}

function describeTakenOut({ kind, name, left, uses, more }: StillUsed): string {
  const others = uses.map(({ file, line, importsIt }) => `${file}:${line}${importsIt ? ' (imports the changed file)' : ''}`);
  const found = others.length === 0 ? 'in no other file' : others.join(', ');
  return `${kind} "${name}", ${left} left in the file. Found: ${found}${more === 0 ? '' : `, and ${more} more`}`;
}

function yesNo(value: boolean | null): string {
  if (value === null) return 'not known';
  return value ? 'yes' : 'no';
}

function list(title: string, items: readonly string[], more = 0): string[] {
  if (items.length === 0) return [`${title}: none`];
  return [`${title}:`, ...items.map((item) => `- ${item}`), ...(more === 0 ? [] : [`- and ${more} more`])];
}

async function showUses(project: Project, uses: readonly Place[]): Promise<string[]> {
  const files = new Map<string, number[]>();
  for (const { file, line } of uses) files.set(file, [...(files.get(file) ?? []), line]);
  const shown: string[] = [];
  for (const [file, lines] of files) {
    const text = await project.read(file);
    if (text !== null) shown.push(asData(`LINES OF ${file}`, showLines(text, lines, LINES_AROUND_USE)));
  }
  return shown;
}

function linesWith(text: string, wanted: string): number[] {
  return text.split('\n').flatMap((line, i) => (line.includes(wanted) ? [i + 1] : []));
}

/** Lines with their numbers: the ones around each given line, or all of them. */
export function showLines(text: string, around: readonly number[] | null = null, distance = 0): string {
  const lines = text.split('\n');
  const isNear = (line: number) => around === null || around.some((center) => Math.abs(center - line) <= distance);
  const near = lines.flatMap((_, i) => (isNear(i + 1) ? [i + 1] : []));
  const shown = near.slice(0, MAX_LINES).map((line, i) => {
    const gap = i > 0 && near[i - 1] !== line - 1 ? '[...]\n' : '';
    return `${gap}${line}: ${lines[line - 1]!.slice(0, MAX_LINE)}`;
  });
  return [...shown, ...(near.length > MAX_LINES ? [`[${near.length - MAX_LINES} more lines]`] : [])].join('\n');
}

/** Checks the Reviewer's answer. Each part of it must name a line that exists. */
export async function parseReview(answer: string, { patch, probe }: Pick<ReviewSubject, 'patch' | 'probe'>, project: Project): Promise<Answers> {
  const bad = (what: string) => new Error(`the Reviewer gave a bad answer (${what}): ${answer.slice(0, 500)}`);
  const value = readJsonAnswer(answer);
  if (value === null) throw bad('not JSON');

  const ours = new Map([[PATCH_FILE, patch], [PROBE_FILE, probe]]);
  const countLines = async (file: string) => (ours.get(file) ?? (await project.read(file)))?.split('\n').length ?? 0;
  const check = async (name: Question): Promise<Answer> => {
    const { answer: said, because, file, line } = Object(value[name]) as Record<string, unknown>;
    if (said !== 'yes' && said !== 'no' && said !== 'cannot tell') throw bad(`${name}: answer`);
    if (typeof because !== 'string' || because.trim() === '') throw bad(`${name}: because`);
    if (typeof file !== 'string' || !Number.isInteger(line)) throw bad(`${name}: file and line`);
    if ((line as number) < 1 || (line as number) > (await countLines(file))) throw bad(`${name}: there is no ${file}:${line}`);
    return { answer: said, because: because.replace(/\s+/g, ' ').trim().slice(0, MAX_SENTENCE), file, line: line as number };
  };
  const answers: Partial<Answers> = {};
  for (const name of QUESTION_NAMES) answers[name] = await check(name);
  return answers as Answers;
}
