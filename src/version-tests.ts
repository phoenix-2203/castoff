import { InstallError, PeerConflictError, runProbe } from './judge.ts';
import type { ProbeOptions, ProbeRequest } from './judge.ts';
import { readAnswer } from './verdict.ts';
import type { Answer, InstallWay, Tested } from './verdict.ts';
import { compareVersions } from './versions.ts';
import type { VersionPlan } from './versions.ts';

/** One version, installed in one way. */
export interface Attempt extends Tested {
  /** What the first run printed. */
  said: string;
  /** npm could not fit the peer dependencies together. */
  isPeerConflict: boolean;
}

export interface TestOptions extends Omit<ProbeOptions, 'install'> {
  /** What was already done before a wait or a kill. It is not done again. */
  done?: readonly Attempt[];
  /** Called after each version, before the next one starts. */
  onAttempt?: (attempt: Attempt) => Promise<void>;
}

/** After the first two versions, one note gets this many more. */
export const MAX_MORE_VERSIONS = 6;

/**
 * Runs the same probe on the old and the current version, and when those two do not give `healed`, on more versions.
 * Only that one version differs: the extras always stay the same.
 */
export async function testVersions(
  request: Omit<ProbeRequest, 'version'>,
  plan: VersionPlan,
  options: TestOptions = {},
): Promise<Attempt[]> {
  const tests = new VersionTests(request, plan, options);
  await tests.runFirstTwo();
  // The newer ones come first, because with a broken current version only they can still change the verdict.
  await tests.runNewer();
  await tests.runOlder();
  return tests.results();
}

class VersionTests {
  readonly #request: Omit<ProbeRequest, 'version'>;
  readonly #plan: VersionPlan;
  readonly #options: TestOptions;
  readonly #attempts: Attempt[];
  /** How the first two were installed. */
  #way: InstallWay = 'normal';
  #more = 0;

  constructor(request: Omit<ProbeRequest, 'version'>, plan: VersionPlan, options: TestOptions) {
    this.#request = request;
    this.#plan = plan;
    this.#options = options;
    this.#attempts = [...(options.done ?? [])];
  }

  /** When either has a peer conflict, both are done again with `legacy-peer-deps`. */
  async runFirstTwo(): Promise<void> {
    const { old, current } = this.#plan;
    const hasConflict = async (version: string) => (await this.#attempt(version, 'normal')).isPeerConflict;
    if ((await hasConflict(old)) || (await hasConflict(current))) {
      this.#way = 'legacy-peer-deps';
      await this.#attempt(old, this.#way);
    }
    const { problem } = await this.#attempt(current, this.#way);
    // Without the version that the project uses there is nothing to compare with.
    if (problem !== null) throw new Error(problem);
  }

  /** Only when the current version has the bug. From low to high, until one does not have it. */
  async runNewer(): Promise<void> {
    const { old, current, above } = this.#plan;
    if (this.#answerOf(current) !== 'bug') return;
    const isCleanKnown = compareVersions(old, current) > 0 && this.#answerOf(old) === 'clean';
    const tried = above.length > MAX_MORE_VERSIONS && !isCleanKnown ? await this.#runFromNewest() : new Set<string>();
    for (const version of above.filter((one) => !tried.has(one))) {
      if (this.#hasCleanBetween(version) || !(await this.#runOneMore(version))) return;
    }
  }

  /**
   * The limit would end the search before it gets to the newest version, so that one goes first. From high to low, until
   * one has the bug or does not have it. Returns the ones it ran.
   */
  async #runFromNewest(): Promise<Set<string>> {
    const tried = new Set<string>();
    for (const version of this.#plan.above.toReversed()) {
      if (!(await this.#runOneMore(version))) break;
      tried.add(version);
      const answer = this.#answerOf(version);
      if (answer === 'bug' || answer === 'clean') break;
    }
    return tried;
  }

  /** Until one has the bug. */
  async runOlder(): Promise<void> {
    const { old, current, below } = this.#plan;
    if (this.#answerOf(current) === 'unfinished') return;
    if (compareVersions(old, current) < 0 && this.#answerOf(old) === 'bug') return;
    for (const version of below) {
      if (!(await this.#runOneMore(version)) || this.#answerOf(version) === 'bug') return;
    }
  }

  /** Without the tries that only showed the need for the other way of installing. */
  results(): Attempt[] {
    const isAgain = (version: string) => this.#attempts.some((one) => one.version === version && one.install !== 'normal');
    return this.#attempts.filter(({ version, install, isPeerConflict }) => {
      if (install !== 'normal') return true;
      // The current one can be needed in both ways, each next to other versions.
      return !isPeerConflict && (version === this.#plan.current || !isAgain(version));
    });
  }

  /** False when this note has had all the versions it gets. */
  async #runOneMore(version: string): Promise<boolean> {
    if (this.#more >= MAX_MORE_VERSIONS) return false;
    this.#more++;
    const { isPeerConflict } = await this.#attempt(version, this.#way);
    if (isPeerConflict && this.#way === 'normal') {
      // Two versions can only be compared when both were installed in the same way.
      await this.#attempt(version, 'legacy-peer-deps');
      await this.#attempt(this.#plan.current, 'legacy-peer-deps');
    }
    return true;
  }

  #answerOf(version: string): Answer | null {
    const codes = this.results().find((one) => one.version === version)?.exitCodes;
    return codes ? readAnswer(codes) : null;
  }

  /** Whether a version without the bug was already found between the current one and this one. */
  #hasCleanBetween(end: string): boolean {
    const isBetween = (version: string) => compareVersions(version, this.#plan.current) > 0 && compareVersions(version, end) < 0;
    return this.#attempts.some(({ version }) => isBetween(version) && this.#answerOf(version) === 'clean');
  }

  async #attempt(version: string, install: InstallWay): Promise<Attempt> {
    const earlier = this.#attempts.find((one) => one.version === version && one.install === install);
    if (earlier !== undefined) return earlier;
    const attempt = { version, install, ...(await this.#run(version, install)) };
    this.#attempts.push(attempt);
    await this.#options.onAttempt?.(attempt);
    return attempt;
  }

  /** A limit, a lost network and the end of the time are not about this version, so they are not caught here. */
  async #run(version: string, install: InstallWay): Promise<Omit<Attempt, 'version' | 'install'>> {
    try {
      const runs = await runProbe({ ...this.#request, version }, { ...this.#options, install });
      return { exitCodes: runs.map(({ exitCode }) => exitCode), problem: null, said: runs[0]!.output.trim(), isPeerConflict: false };
    } catch (error) {
      if (!(error instanceof InstallError) || this.#options.signal?.aborted) throw error;
      return { exitCodes: null, problem: error.message, said: '', isPeerConflict: error instanceof PeerConflictError };
    }
  }
}
