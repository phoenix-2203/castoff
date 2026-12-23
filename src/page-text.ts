import { HOUR } from './clock.ts';
import type { PageNote } from './page-data.ts';
import type { Try } from './try-log.ts';
import { cleanText } from './try-report.ts';
import type { CheckReport } from './try-report.ts';
import { describeNotTested } from './verdict.ts';

// What the page says about one note, in one line.

const MAX_LINE = 260;
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = [
  ...['January', 'February', 'March', 'April', 'May', 'June'],
  ...['July', 'August', 'September', 'October', 'November', 'December'],
];

/** The runs are made in Lagos (Africa/Lagos), which is one hour ahead of UTC all year. */
export const LAGOS_MS = HOUR;

export function showClock(time: number): string {
  return new Date(time + LAGOS_MS).toISOString().slice(11, 16);
}

export function showDay(time: number): string {
  const day = new Date(time + LAGOS_MS);
  return `${DAYS[day.getUTCDay()]} ${day.getUTCDate()} ${MONTHS[day.getUTCMonth()]} ${day.getUTCFullYear()}`;
}

export function count(number: number, one: string, more: string): string {
  return `${number} ${number === 1 ? one : more}`;
}

/** One line of text from elsewhere, as a sentence. It is cut between two words when it is long. */
export function shorten(text: string): string {
  const line = cleanText(text);
  if (line.length <= MAX_LINE) return /[.!?)]$/.test(line) ? line : `${line}.`;
  const start = line.slice(0, MAX_LINE);
  return `${start.slice(0, Math.max(start.lastIndexOf(' '), MAX_LINE / 2))} …`;
}

/** The package with the version the project uses, or as much of that as the log has. */
export function currentPackage({ story: { versions } }: PageNote): string {
  return [versions?.packageName ?? 'not known', versions?.versions?.current].filter(Boolean).join(' ');
}

export function oldPackage({ story: { versions } }: PageNote): string {
  return [versions?.packageName ?? 'the package', versions?.versions?.old].filter(Boolean).join(' ');
}

/** What was run in the project with the patch. Only for a patch whose try did not fail. */
export function describeTry(tried: Try | null): string {
  if (tried === null) return 'It was not tried in the project yet, so none of its checks ran.';
  if (tried.result !== 'passed') return `Its checks could not be tried: ${shorten(tried.reasons[0] ?? 'no reason was given')}`;
  const checks = tried.report?.checks ?? [];
  const ran = checks.filter(({ status }) => status === 'passed').map(describeCheck);
  const rest = checks.filter(({ status }) => status !== 'passed').map(({ what }) => what);
  return `Ran with the patch, and passed: ${ran.join('; ')}.${rest.length === 0 ? '' : ` Did not run: ${rest.join('; ')}.`}`;
}

function describeCheck({ what, counts }: CheckReport): string {
  if (counts === null) return what;
  const { passed, failed } = counts.after;
  const old = failed === 0 ? '' : `, and ${failed} that also ${failed === 1 ? 'fails' : 'fail'} without it`;
  return `${what} (${count(passed, 'test', 'tests')}${old})`;
}

/** Why a patch is not to be used yet: there is none, a check failed, or what the Reviewer said. */
export function describeObjection({ story, review, tried }: PageNote): string {
  const { patch, remarks } = story.result!;
  if (patch === null) return shorten(`No patch: ${(remarks ?? 'there is none').replace(/^no patch: /, '')}`);
  if (tried?.result === 'failed') return shorten(`A check failed: ${tried.reasons[0] ?? 'no reason was given'}`);
  if (review === null) return 'The patch was not reviewed yet.';
  const [reason = 'no reason was given'] = review.reasons;
  return shorten(review.result === 'could_not_review' ? `The review did not work: ${reason}` : reason);
}

/** Why a note has the answer it has, for the ones without a patch. */
export function describeWhy(note: PageNote): string {
  const { result } = note.story;
  switch (result?.verdict) {
    case undefined:
      return 'The run ended before it had an answer.';
    case 'still_broken': {
      const leftOut = result.newerNotTested ? ` ${describeNotTested(result.newerNotTested)}.` : '';
      return `The version in use still has the bug.${leftOut}`;
    }
    case 'not_reproduced':
      return 'The probe did not show the bug on any version we could compare with, so it proves nothing.';
    case 'could_not_tell':
      return 'Our probe could not tell.';
    case 'flaky':
      return 'The runs of our probe disagree.';
    case 'error':
      return shorten(`Something broke: ${result.reason}`);
    default:
      return shorten(result!.reason);
  }
}
