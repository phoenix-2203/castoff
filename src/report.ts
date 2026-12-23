import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describeClock, readClock } from './clock.ts';
import type { ClockReport, LogLine } from './clock.ts';
import type { RecheckedRun } from './crew.ts';
import { asPlainText } from './gatekeeper.ts';
import { HELPER } from './historian.ts';
import { REVIEW_RESULTS, ReviewLog } from './review-log.ts';
import type { ReadReview } from './review-log.ts';
import { readRun } from './runs.ts';
import { readStories } from './stories.ts';
import type { Story } from './stories.ts';
import { applyTries, TryLog } from './try-log.ts';
import type { Try } from './try-log.ts';
import { describeRan, ranTests, TRY_RESULTS } from './try-report.ts';
import { describeExitCodes, describeNotTested, readAnswer } from './verdict.ts';
import type { Verdict } from './verdict.ts';
import type { NoteResult } from './workflow.ts';

const VERDICTS: readonly Verdict[] = [
  ...(['healed', 'update_first', 'still_broken', 'not_reproduced', 'could_not_tell', 'flaky'] as const),
  ...(['not_a_workaround', 'not_fixed_upstream', 'cannot_test', 'error'] as const),
];
const NOT_RUN = "**The project's own tests were not run.**";
/** As a recheck names the notes that the first run did not finish. */
const NO_VERDICT = 'no verdict';
const MAX_REMARKS = 1500;
const MAX_REPAIR_WORDS = 500;

type Reviews = ReadonlyMap<string, ReadReview>;
type Tries = ReadonlyMap<string, Try>;

/** Writes `morning.md` in the folder of a run, from its night log, its reviews and its tries. Returns the file and its first line. */
export function saveReport(root: string, name: string): { file: string; firstLine: string } {
  const run = readRun(root, name);
  const report = writeReport(run.name, run.lines, new ReviewLog(run.dir).read(), new TryLog(run.dir).read());
  const file = join(run.dir, 'morning.md');
  writeFileSync(file, report);
  return { file, firstLine: report.split('\n')[0]! };
}

/** The morning report. Every number in it is counted from the log, or from the reviews and the tries when there are any. */
export function writeReport(name: string, lines: readonly LogLine[], saved: Reviews | null = null, tries: Tries | null = null): string {
  const reviews = saved === null ? null : applyTries(saved, tries);
  const stories = readStories(lines);
  const clock = readClock(lines);
  const start = (lines.find(({ event }) => event === 'start')?.result ?? {}) as { rehearsal?: boolean; recheck?: RecheckedRun };
  const stop = lines.findLast(({ event }) => event === 'stop')?.result as { reason?: string } | undefined;
  const decided = stories.filter(({ result }) => result !== null).length;
  const errors = withVerdict(stories, 'error').length;
  const healed = withVerdict(stories, 'healed').length;
  const { recheck } = start;
  const title =
    `# ${start.rehearsal === true ? 'Rehearsal: ' : ''}${recheck === undefined ? '' : `Recheck of ${code(recheck.run)}: `}${count(decided, 'note', 'notes')} got a verdict ` +
    `(${count(errors, 'error', 'errors')}) and ` +
    `${count(healed, 'workaround', 'workarounds')} can come off`;
  return [
    title,
    `Run ${code(name)}. It ended because: ${stop?.reason === undefined ? 'it was killed, or is still going on' : plain(stop.reason)}.`,
    ...(recheck === undefined ? [] : compareRuns(recheck, stories)),
    '## What is proven',
    ...(reviews === null ? [] : [countReviews(reviews), `A review is made by a model and can be wrong.${describeTestRuns(stories, tries)}`]),
    ...(tries === null ? [] : [countTries(tries)]),
    ...proven(stories, reviews, tries),
    '## What needs you',
    ...needsYou(stories, tries),
    '## What went wrong',
    ...wentWrong(stories, lines, clock),
    '## What was not tested',
    ...notTested(stories, tries),
    '## The clock',
    list(describeClock(clock)),
    '## Verdicts',
    ...countRepairs(stories),
    verdictTable(stories),
    '',
  ].join('\n\n');
}

/** What the first run said about the same notes, next to what this one says. */
function compareRuns({ run, leftOut, before, leftOutBefore }: RecheckedRun, stories: readonly Story[]): string[] {
  const now = (verdict: string) => stories.filter(({ result }) => (result?.verdict ?? NO_VERDICT) === verdict).length;
  const verdicts = [...VERDICTS, NO_VERDICT].map((verdict) => ({ verdict, cells: [before[verdict] ?? 0, now(verdict), leftOutBefore[verdict] ?? 0] }));
  const rows = verdicts
    .filter(({ verdict, cells }) => verdict !== NO_VERDICT || cells.some((notes) => notes > 0))
    .map(({ verdict, cells }) => `| ${verdict === NO_VERDICT ? verdict : code(verdict)} | ${cells.join(' | ')} |`);
  const total = Object.values(before).reduce((sum, notes) => sum + notes, 0);
  return [
    `This run does ${count(total, 'note', 'notes')} of the run ${code(run)} again. ${count(leftOut, 'note was', 'notes were')} left out, and nothing about those has changed.`,
    ['| Verdict | Before | Now | Left out |', '|---|---|---|---|', ...rows].join('\n'),
  ];
}

/** A review looks at the patch. It never changes a verdict. */
function countReviews(reviews: Reviews): string {
  const all = [...reviews.values()];
  const counts = REVIEW_RESULTS.map((result) => `${code(result)} ${all.filter((review) => review.result === result).length}`);
  return `Reviews of the patches: ${counts.join(', ')}.`;
}

function describeReview(review: ReadReview | undefined): string[] {
  if (review === undefined) return ['Review of the patch: none yet'];
  const { result, reasons, worthChecking } = review;
  return [
    [`Review of the patch: ${code(result)}`, ...reasons.map((reason) => `  - ${plain(reason)}`)].join('\n'),
    ...(worthChecking === null ? [] : [`Worth checking: ${plain(worthChecking)}`]),
  ];
}

function patched(stories: readonly Story[]): Story[] {
  return withVerdict(stories, 'healed').filter(({ result }) => result!.patch !== null);
}

/** The patches for which tests of their project ran, on GitHub. */
function withTests(stories: readonly Story[], tries: Tries | null): Story[] {
  return patched(stories).filter(({ id }) => ranTests(tries?.get(id)?.report ?? null));
}

/** Goes after a sentence. Says for which patches the project's own tests were not run, and nothing when they all were. */
function describeTestRuns(stories: readonly Story[], tries: Tries | null): string {
  const [all, ran] = [patched(stories).length, withTests(stories, tries).length];
  if (ran === 0) return ` ${NOT_RUN}`;
  return ran === all ? '' : ` The project's own tests were run for ${ran} of ${count(all, 'patch', 'patches')}.`;
}

function countTries(tries: Tries): string {
  const all = [...tries.values()];
  const counts = TRY_RESULTS.map((result) => `${code(result)} ${all.filter((one) => one.result === result).length}`);
  return `Tries of the patches in their projects: ${counts.join(', ')}.`;
}

function describeTry(one: Try | undefined): string {
  if (one === undefined) return 'Try in the project: none yet. Nothing was run in the project';
  const { result, reasons, job, report } = one;
  const checks = report?.checks ?? [];
  const ran = describeRan(checks);
  const notRun = checks.filter(({ status }) => status === 'not_run' || status === 'undecided');
  const rest =
    ran.length === 0
      ? ['So nothing was run in the project that says anything about this patch']
      : notRun.map(({ what, status, why }) => `${status === 'not_run' ? 'Not run' : 'Undecided'}: ${what}: ${why ?? 'no reason was given'}`);
  const details = [...reasons, ...ran.map((what) => `Ran without and with the patch: ${what}`), ...rest];
  return [`Try in the project: ${code(result)}${job === null ? '' : `, on GitHub: ${job}`}`, ...details.map((detail) => `  - ${plain(detail)}`)].join('\n');
}

function proven(stories: readonly Story[], reviews: Reviews | null, tries: Tries | null): string[] {
  const healed = withVerdict(stories, 'healed');
  const broken = withVerdict(stories, 'still_broken');
  const parts = healed.map((story) => {
    const { patch, remarks, gate } = story.result!;
    const lines = [
      describePlace(story),
      `The bug is in ${describeVersion(story, 'old')}, and gone in ${describeVersion(story, 'current')}. Three runs each${describeRepair(story)}`,
      ...describeExtras(story),
      `Pull request: ${gate?.url ?? 'none'}, ${plain(gate?.says ?? 'none was opened')}`,
      `${patch === null ? 'No patch.' : `Patch: ${code(patch)}.`}${ranTests(tries?.get(story.id)?.report ?? null) ? '' : ` ${NOT_RUN}`}`,
      ...(patch === null || tries === null ? [] : [describeTry(tries.get(story.id))]),
      ...(patch === null || reviews === null ? [] : describeReview(reviews.get(story.id))),
    ];
    const said = remarks === null ? '' : `\n\nWhat the Remover said about the patch, unchecked:\n\n${asPlainText(remarks.slice(0, MAX_REMARKS))}`;
    return `### Can come off: ${code(story.id)}\n\n${list(lines)}${said}`;
  });
  if (healed.length === 0) parts.push('No workaround was proven to be unnecessary.');
  if (broken.length > 0) {
    parts.push('### Still needed');
    parts.push(list(broken.map((story) => `${describePlace(story)}. The bug is still in ${describeVersion(story, 'current')}${describeTried(story)}${describeRepair(story)}`)));
  }
  return parts;
}

function needsYou(stories: readonly Story[], tries: Tries | null): string[] {
  const untested = patched(stories).length - withTests(stories, tries).length;
  const healed = withVerdict(stories, 'healed');
  const isOpen = ({ gate }: NoteResult) => gate !== null && !gate.merged && gate.pull !== null;
  const items = [
    ...healed
      .filter(({ result }) => isOpen(result!))
      .map(({ id, result }) => `Look at the open pull request ${result!.gate!.url} for ${code(id)}: ${plain(result!.gate!.says)}`),
    ...healed
      .filter(({ result }) => result!.gate?.pull === null && result!.gate.says.startsWith('the pull request could not'))
      .map(({ id, result }) => `${code(id)} has no pull request: ${plain(result!.gate!.says)}`),
    ...healed
      .filter(({ result }) => result!.patch === null)
      .map(({ id, result }) => `Write the patch for ${code(id)} by hand: ${plain(result!.remarks ?? 'there is none')}`),
    ...withVerdict(stories, 'update_first').map(
      (story) =>
        `Update first: ${describePlace(story)}. The bug is in ${describeVersion(story, 'current')}. ` +
        `The first one we tested without the bug is ${describeUpdate(story)}${describeTried(story)}${describeRepair(story)}`,
    ),
    ...withVerdict(stories, 'not_reproduced').map(
      (story) =>
        `${describePlace(story)}. The probe did not show the bug in ${describeVersion(story, 'old')}, so it proves nothing` +
        `${describeTried(story)}${describeRepair(story)}`,
    ),
    ...withVerdict(stories, 'flaky').map((story) => `${describePlace(story)}. The runs disagree: ${plain(story.result!.reason)}${describeRepair(story)}`),
    ...patched(stories)
      .filter(({ id }) => tries?.get(id)?.result === 'failed')
      .map(({ id }) => `Look at the patch for ${code(id)}: something new went wrong when it was tried in its project`),
    ...(untested > 0
      ? [
          `Before you use a patch${untested === patched(stories).length ? '' : ' whose tests were not run'}, run the project's own tests. ` +
            'The probes are about the packages, not about the patches',
        ]
      : []),
  ];
  return [items.length === 0 ? 'Nothing.' : list(items)];
}

function wentWrong(stories: readonly Story[], lines: readonly LogLine[], clock: ClockReport): string[] {
  const eventsOf = (event: string) => lines.filter((line) => line.event === event);
  const waits = new Map<string, number>();
  for (const { result } of eventsOf('wait')) {
    const { reason } = result as { reason: string };
    waits.set(reason, (waits.get(reason) ?? 0) + 1);
  }
  const searches = eventsOf('step_failed').filter(({ role }) => role === 'scout').length;
  const items = [
    ...withVerdict(stories, 'error').map((story) => `${describePlace(story)}. ${plain(story.result!.reason)}`),
    ...eventsOf('cut_off').map(({ noteId, result }) => `${code(noteId ?? '')} was cut off: ${plain(String(result))}`),
    ...(clock.restarts > 0 ? [`The run was started again ${count(clock.restarts, 'time', 'times')}`] : []),
    ...(clock.gaps.length > 0 ? [`The Mac slept ${count(clock.gaps.length, 'time', 'times')}`] : []),
    ...[...waits].map(([reason, times]) => `Waited ${count(times, 'time', 'times')}: ${plain(reason)}`),
    ...(searches > 0 ? [`${count(searches, 'search', 'searches')} for notes failed`] : []),
  ];
  return [items.length === 0 ? 'Nothing.' : list(items)];
}

function notTested(stories: readonly Story[], tries: Tries | null): string[] {
  const ran = withTests(stories, tries).length;
  const because = (verdict: Verdict) =>
    withVerdict(stories, verdict).map((story) => `${describePlace(story)}. ${plain(story.result!.reason)}${describeRepair(story)}`);
  const parts = [
    ran === 0
      ? "No project's own test suite was run, for any note."
      : `Tests of the project were run for ${count(ran, 'patch', 'patches')}, on GitHub, and only the ones named under each. No project's own test suite was run for any other note.`,
  ];
  const add = (title: string, items: string[]) => {
    if (items.length > 0) parts.push(`### ${title}`, list(items));
  };
  add('Our probe could not tell', because('could_not_tell'));
  add('Cannot be tested here', because('cannot_test'));
  add('Not a workaround', because('not_a_workaround'));
  add('Not fixed upstream', because('not_fixed_upstream'));
  add('Started, but without a verdict', stories.filter(({ result }) => result === null).map(describePlace));
  return parts;
}

/** How often our own probe was the problem at first, and what the one repair did about it. */
function countRepairs(stories: readonly Story[]): string[] {
  const tried = stories.filter(({ result }) => result?.secondTry);
  if (tried.length === 0) return [];
  const repaired = tried.filter(isRepaired);
  const still = withVerdict(repaired, 'could_not_tell').length;
  return [
    `${count(tried.length, 'probe', 'probes')} could not tell at first and got one try at a repair. ` +
      `Changed and judged again: ${repaired.length}, of which ${still} still could not tell. Left as it was: ${tried.length - repaired.length}.`,
  ];
}

function isRepaired({ result }: Story): boolean {
  return Boolean(result?.secondTry?.second);
}

/** Goes after what is said about a note. Empty when its probe got no second try. */
function describeRepair({ result }: Story): string {
  const secondTry = result?.secondTry;
  if (!secondTry) return '';
  if (secondTry.second === null) return `. The one repair changed nothing: ${plain(secondTry.says.slice(0, MAX_REPAIR_WORDS))}`;
  return `. This is after one repair of the probe. At first ${describeExitCodes(secondTry.first)}`;
}

function verdictTable(stories: readonly Story[]): string {
  const rows = VERDICTS.map((verdict) => {
    const notes = withVerdict(stories, verdict);
    return `| ${code(verdict)} | ${notes.length} | ${notes.filter(isRepaired).length} |`;
  });
  return ['| Verdict | Notes | Of these with a repaired probe |', '|---|---|---|', ...rows].join('\n');
}

function withVerdict(stories: readonly Story[], verdict: Verdict): Story[] {
  return stories.filter(({ result }) => result?.verdict === verdict);
}

function describePlace({ repo, path, url }: Story): string {
  return `${code(repo)}, ${code(path)}, about ${url}`;
}

/** The version, and for the current one where it was read from. */
function describeVersion({ versions }: Story, which: 'old' | 'current'): string {
  if (versions === null) return `the ${which} version`;
  const { packageName, versions: numbers, currentFrom } = versions;
  const version = code(`${packageName} ${numbers[which]}`);
  return which === 'old' ? version : `${version}, which the project uses (read from ${plain(currentFrom[packageName] ?? 'an unknown place')})`;
}

function describeUpdate({ versions, result }: Story): string {
  return code([versions?.packageName, result!.updateTo].filter(Boolean).join(' '));
}

const ANSWERS = {
  ...{ bug: 'has the bug', clean: 'does not have it', unsure: 'could not tell' },
  ...{ flaky: 'the runs disagree', unfinished: 'the probe did not finish' },
};

/** Goes after what is said about a note. Empty in logs from before more than two versions were tried. */
function describeTried({ result, versions: looked }: Story): string {
  const tested = result?.tested ?? [];
  if (tested.length === 0) return '';
  const helpers = Object.entries(looked?.extraPackages ?? {}).filter(([name]) => looked!.currentFrom[name] === HELPER);
  const beside = helpers.map(([name, version]) => `, each together with ${code(`${name} ${version}`)} (${HELPER})`).join('');
  const versions = tested.map(({ version, exitCodes }) => `${code(version)} ${exitCodes === null ? 'could not be installed' : ANSWERS[readAnswer(exitCodes)]}`);
  const notTested = result?.newerNotTested ? `. ${describeNotTested(result.newerNotTested)}` : '';
  return `. Versions tried: ${versions.join(', ')}${beside}${notTested}`;
}

function describeExtras({ versions }: Story): string[] {
  const extras = Object.entries(versions?.extraPackages ?? {});
  if (extras.length === 0) return [];
  const describeSource = (from = 'an unknown place') => (from === HELPER ? HELPER : `read from ${plain(from)}`);
  const named = extras.map(([name, version]) => `${code(`${name} ${version}`)} (${describeSource(versions!.currentFrom[name])})`);
  return [`Tested together with ${named.join(', ')}`];
}

function count(number: number, one: string, more: string): string {
  return `${number} ${number === 1 ? one : more}`;
}

function list(items: readonly string[]): string {
  return items.map((item) => `- ${item}`).join('\n');
}

function code(text: string): string {
  return `\`${text.replaceAll('`', "'")}\``;
}

/** Text from elsewhere on one line, where nothing in it can become markup. */
function plain(text: string): string {
  return text.replace(/\s+/g, ' ').trim().replace(/[\\`*_[\]<>|]/g, String.raw`\$&`);
}
