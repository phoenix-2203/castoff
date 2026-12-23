export type Verdict =
  | 'healed'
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

export const RUNS_PER_VERSION = 3;

/** `exitCodes` is null when no probe ran. */
export function decideVerdict(facts: IssueFacts, exitCodes: ProbeExitCodes | null): Decision {
  const decided = decideFromFacts(facts);
  if (decided !== null) return decided;
  if (exitCodes === null) return { verdict: 'error', reason: 'the probe was not run' };
  return compareRuns(exitCodes);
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

function compareRuns({ old, current }: ProbeExitCodes): Decision {
  const summary = describeExitCodes({ old, current });

  for (const [name, codes] of [['old', old], ['current', current]] as const) {
    if (codes.length !== RUNS_PER_VERSION) {
      return {
        verdict: 'error',
        reason: `expected ${RUNS_PER_VERSION} runs on the ${name} version, got ${codes.length}`,
      };
    }
    if (!codes.every((code) => code === 0 || code === 1 || code === 2)) {
      return { verdict: 'error', reason: `a run did not finish with exit 0, 1 or 2: ${summary}` };
    }
  }

  // This comes first: a probe that does not work on one version says nothing, whatever it says on the other.
  if (neverTold(old) || neverTold(current)) return { verdict: 'could_not_tell', reason: summary };
  if (disagree(old) || disagree(current)) return { verdict: 'flaky', reason: summary };
  if (old[0] !== 1) return { verdict: 'not_reproduced', reason: summary };
  return { verdict: current[0] === 0 ? 'healed' : 'still_broken', reason: summary };
}

function neverTold(codes: readonly (number | null)[]): boolean {
  return codes.every((code) => code === 2);
}

function disagree(codes: readonly (number | null)[]): boolean {
  return codes.some((code) => code !== codes[0]);
}

export function describeExitCodes({ old, current }: ProbeExitCodes): string {
  const list = (codes: readonly (number | null)[]) => codes.map((code) => code ?? 'none').join(', ');
  return `old exited ${list(old)}, current exited ${list(current)}`;
}
