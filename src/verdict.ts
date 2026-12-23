import { compareVersions } from './versions.ts';
import type { VersionPick } from './versions.ts';

export type Verdict =
  | 'healed'
  | 'update_first'
  | 'still_broken'
  | 'not_reproduced'
  | 'could_not_tell'
  | 'flaky'
  | 'not_a_workaround'
  | 'not_fixed_upstream'
  | 'cannot_test'
  | 'error';

export interface IssueFacts {
  /** How the note uses the link. `own_change`: the link is the change that added the workaround. */
  link: 'workaround' | 'mention' | 'own_change';
  kind: 'issue' | 'pull_request';
  state: 'open' | 'closed';
  /** GitHub's `state_reason`. Null for pull requests and for old issues. */
  stateReason: string | null;
  /** Pull requests only. False for issues. */
  merged: boolean;
  /** Why a probe cannot run here (browser, other OS, non-npm, disk), or null when it can. */
  cannotTest: string | null;
}

/** One entry per run. Null means the run ended without an exit code, such as a timeout. */
export interface ProbeExitCodes {
  old: readonly (number | null)[];
  current: readonly (number | null)[];
}

export interface Decision {
  verdict: Verdict;
  reason: string;
}

/** With `legacy-peer-deps`, npm accepts versions that do not allow each other as peers, but adds no missing peers. */
export type InstallWay = 'normal' | 'legacy-peer-deps';

/** What the probe did on one version. */
export interface Tested {
  version: string;
  install: InstallWay;
  /** Null when the version could not be installed. */
  exitCodes: readonly (number | null)[] | null;
  /** Why it could not be installed. */
  problem: string | null;
}

export interface Judgement extends Decision {
  /** The two versions that say most, and what the probe did on them. The old one is only newer when nothing older ran. */
  versions: VersionPick;
  exitCodes: ProbeExitCodes;
  install: InstallWay;
  /** The lowest newer version that was tested and does not have the bug. Only for `update_first`. */
  updateTo: string | null;
  /** How many newer versions were left out because of the limit. Only for `still_broken`, else 0. */
  newerNotTested: number;
}

export const RUNS_PER_VERSION = 3;

/** What the three runs on one version say. `unfinished`: a run ended in another way than with exit 0, 1 or 2. */
export type Answer = 'bug' | 'clean' | 'unsure' | 'flaky' | 'unfinished';

export function readAnswer(codes: readonly (number | null)[]): Answer {
  const isKnown = (code: number | null) => code === 0 || code === 1 || code === 2;
  if (codes.length !== RUNS_PER_VERSION || !codes.every(isKnown)) return 'unfinished';
  if (codes.some((code) => code !== codes[0])) return 'flaky';
  return (['clean', 'bug', 'unsure'] as const)[codes[0]!]!;
}

/** A version other than the current one, next to the current one installed in the same way. */
interface Pair {
  version: string;
  install: InstallWay;
  exitCodes: ProbeExitCodes;
  other: Answer;
  current: Answer;
}

/**
 * The verdict from every version that was tested. Which one is older or newer goes by its number, never by its date.
 * `above` has the newer versions that could be tried. With `still_broken`, only the limit can have left any of them out.
 */
export function decideVerdict(facts: IssueFacts, tested: readonly Tested[], current: string, above: readonly string[] = []): Judgement {
  const alone = tested.find(({ version, exitCodes }) => version === current && exitCodes !== null);
  const codes = alone?.exitCodes ?? [];
  const { why, pair, verdict, updateTo = null } = conclude(tested, current, codes);
  const newerNotTested = verdict === 'still_broken' ? above.filter((version) => !tested.some((one) => one.version === version)).length : 0;
  const leftOut = newerNotTested === 0 ? '' : `; ${describeNotTested(newerNotTested)}`;
  const reason = [...(why === undefined ? [] : [why]), describeTested(tested, current) + leftOut].join(': ');
  const decision = decideFromFacts(facts) ?? (alone === undefined ? { verdict: 'error', reason: 'the probe was not run' } : { verdict, reason });
  return {
    ...decision,
    versions: { old: pair?.version ?? current, current },
    exitCodes: pair?.exitCodes ?? { old: codes, current: codes },
    install: pair?.install ?? alone?.install ?? 'normal',
    updateTo,
    newerNotTested,
  };
}

export function describeNotTested(newer: number): string {
  return `${newer} newer ${newer === 1 ? 'version was' : 'versions were'} not tested, because of the limit`;
}

interface Conclusion {
  verdict: Verdict;
  /** The pair that says most. */
  pair: Pair | undefined;
  why?: string;
  updateTo?: string;
}

function conclude(tested: readonly Tested[], current: string, codes: readonly (number | null)[]): Conclusion {
  const pairs = pairUp(tested, current);
  const older = pairs.filter(({ version }) => compareVersions(version, current) < 0);
  const newer = pairs.filter(({ version }) => compareVersions(version, current) > 0);
  const healed = older.find((pair) => pair.other === 'bug' && pair.current === 'clean');
  if (healed !== undefined) return { verdict: 'healed', pair: healed };

  const answer = readAnswer(codes);
  if (answer === 'unfinished') return { verdict: 'error', pair: older[0], why: 'a run did not finish with exit 0, 1 or 2' };
  if (answer === 'bug') return concludeBroken(older, newer);
  if (older.length > 0) return weigh(older);
  // A newer version that shows the bug, or does not, says nothing here.
  const [pair] = newer;
  if (answer === 'flaky') return { verdict: 'flaky', pair };
  if (answer === 'unsure') return { verdict: 'could_not_tell', pair };
  const hasFailed = tested.some(({ version, exitCodes }) => exitCodes === null && compareVersions(version, current) < 0);
  if (hasFailed) return { verdict: 'error', pair, why: 'no older version could be installed' };
  return { verdict: 'not_reproduced', pair, why: 'there is no older version to compare with' };
}

/** The current version has the bug, so what is left to know is whether a newer one does not. */
function concludeBroken(older: readonly Pair[], newer: readonly Pair[]): Conclusion {
  const clean = newer.filter((pair) => pair.other === 'clean' && pair.current === 'bug');
  const [lowest] = clean.sort((a, b) => compareVersions(a.version, b.version));
  if (lowest !== undefined) return { verdict: 'update_first', pair: older[0] ?? lowest, updateTo: lowest.version };
  const pairs = [...older, ...newer];
  const clear = pairs.find(({ other }) => other === 'bug' || other === 'clean');
  const unsure = pairs.find(({ other }) => other === 'unsure');
  if (clear === undefined && unsure !== undefined) return { verdict: 'could_not_tell', pair: unsure };
  return { verdict: 'still_broken', pair: clear ?? pairs[0] };
}

function pairUp(tested: readonly Tested[], current: string): Pair[] {
  return tested.flatMap(({ version, install, exitCodes }) => {
    const partner = tested.find((one) => one.version === current && one.install === install)?.exitCodes;
    if (version === current || !exitCodes || !partner) return [];
    const codes = { old: exitCodes, current: partner };
    return [{ version, install, exitCodes: codes, other: readAnswer(exitCodes), current: readAnswer(partner) }];
  });
}

/** From the one that says most to the one that says least. */
const RANKING = ['not_reproduced', 'could_not_tell', 'flaky', 'error'] as const;

/** The most that any of these pairs says, when none of them settles it. */
function weigh(pairs: readonly Pair[]): Conclusion {
  const conclusions = pairs.map((pair) => ({ verdict: sayOne(pair), pair }));
  return conclusions.sort((a, b) => RANKING.indexOf(a.verdict) - RANKING.indexOf(b.verdict))[0]!;
}

function sayOne({ other, current }: Pair): (typeof RANKING)[number] {
  const answers = [other, current];
  if (answers.includes('unfinished')) return 'error';
  // This comes first: a probe that does not work on one version says nothing, whatever it says on the other.
  if (answers.includes('unsure')) return 'could_not_tell';
  // The current version can only have the bug here when it depends on the way of installing.
  return answers.includes('flaky') || current === 'bug' ? 'flaky' : 'not_reproduced';
}

/** The verdict when the facts settle it without a probe, else null. */
export function decideFromFacts(facts: IssueFacts): Decision | null {
  if (facts.link === 'mention') {
    return { verdict: 'not_a_workaround', reason: 'the note only mentions the link' };
  }
  if (facts.link === 'own_change') {
    return { verdict: 'not_a_workaround', reason: 'the link is the change that added the workaround' };
  }

  const notFixed = whyNotFixed(facts);
  if (notFixed !== null) return { verdict: 'not_fixed_upstream', reason: notFixed };

  if (facts.cannotTest !== null) return { verdict: 'cannot_test', reason: facts.cannotTest };
  return null;
}

function whyNotFixed(facts: IssueFacts): string | null {
  if (facts.state === 'open') return 'still open';
  if (facts.kind === 'pull_request' && !facts.merged) return 'closed without merging';
  if (facts.stateReason === 'not_planned') return 'closed as not planned';
  return null;
}

/** Each version once, from low to high. The current one can be there for two ways of installing: the first one counts. */
export function sortTested(tested: readonly Tested[]): Tested[] {
  const first = tested.filter((one, i) => tested.findIndex(({ version }) => version === one.version) === i);
  return first.sort((a, b) => compareVersions(a.version, b.version));
}

function describeTested(tested: readonly Tested[], current: string): string {
  return sortTested(tested)
    .map(({ version, exitCodes }) => {
      const name = version === current ? `${version} (current)` : version;
      return exitCodes === null ? `${name} could not be installed` : `${name} exited ${listCodes(exitCodes)}`;
    })
    .join('; ');
}

export function describeExitCodes({ old, current }: ProbeExitCodes): string {
  return `old exited ${listCodes(old)}, current exited ${listCodes(current)}`;
}

function listCodes(codes: readonly (number | null)[]): string {
  return codes.map((code) => code ?? 'none').join(', ');
}
