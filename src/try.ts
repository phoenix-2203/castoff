import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { join, sep } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { NOTE_WAIT_MS, WAIT_MS } from './crew.ts';
import { hasFiles, readRef } from './gatekeeper.ts';
import { gh, ghBytes, ghJson } from './github.ts';
import { takeLock } from './night.ts';
import { OWN_REPO } from './own-repo.ts';
import { saveFile } from './prover.ts';
import { ReviewLog } from './review-log.ts';
import { isFinished, readRun } from './runs.ts';
import type { SavedRun } from './runs.ts';
import { prepareState, tryFile } from './state.ts';
import { readStories } from './stories.ts';
import type { Story } from './stories.ts';
import { TryLog } from './try-log.ts';
import type { Try } from './try-log.ts';
import { checkInputs, decideTry, describeRan, MAX_REPORT_BYTES, parseReport, TRY_ARTIFACT, TRY_FILE, TRY_RESULTS, TRY_WORKFLOW } from './try-report.ts';
import type { TryInputs, TryReport } from './try-report.ts';
import { readOnlyFile } from './unzip.ts';
import { NoteClocks } from './waiting.ts';
import { errorText, oneLine, sayWaits, work } from './work.ts';

export interface TryOptions {
  /** The project folder. */
  root: string;
  /** The run, named by its folder in `runs/`. */
  run: string;
  say: (line: string) => void;
  waitMs?: number;
  /** How often to look at a job. */
  pollMs?: number;
  /** How long to look for a job when it is not known whether it was started, before it is started again. */
  findMs?: number;
  /** How long one job may take, from its start until its result is read. */
  jobMs?: number;
}

/** What is saved about a job before it is started, so that a kill never makes a second one. */
interface Started {
  inputs: TryInputs;
  /** When GitHub was asked to start it. Null before that. */
  askedAt: string | null;
  /** GitHub said yes. After this it is never asked again. */
  isAccepted: boolean;
  /** The number of the job, once it is known. */
  job: number | null;
}

interface Job {
  id: number;
  display_title: string;
  status: string;
  conclusion: string | null;
  html_url: string;
}

const AT_ONCE = 4;
const POLL_MS = 15_000;
const FIND_MS = 2 * 60_000;
/** A job ends by itself after 25 minutes. The rest is for GitHub to find a machine. */
const JOB_MS = 60 * 60_000;
const ACTIONS = `repos/${OWN_REPO}/actions`;

/** Tries the patch of every healed note of a finished run on GitHub. Notes that already have a try are left alone. */
export async function tryRun(options: TryOptions): Promise<void> {
  const { root, say } = options;
  const { name } = readRun(root, options.run);
  prepareState(root);
  // Not the lock of the crew: this uses none of its folders, so a crew can work at the same time.
  const lock = takeLock(root, 'try');
  try {
    const run = readRun(root, name);
    if (!isFinished(run)) throw new Error(`the run ${name} is not finished`);
    const log = new TryLog(run.dir);
    log.repair();
    const queue = await findTryable(run, log, options);
    const workOff = async () => {
      for (let next = queue.shift(); next !== undefined; next = queue.shift()) {
        const { story, inputs } = next;
        say(`${story.id}: started`);
        log.add(await tryNote(story.id, inputs, run, options));
        rmSync(tryFile(root, run.name, story.id), { force: true });
      }
    };
    // All of them end before the lock is given back, also when one breaks.
    const ended = await Promise.allSettled(Array.from({ length: AT_ONCE }, workOff));
    for (const one of ended) if (one.status === 'rejected') throw one.reason;
    for (const line of describeTries([...(log.read()?.values() ?? [])])) say(line);
  } finally {
    lock.release();
  }
}

interface Tryable {
  story: Story;
  inputs: Partial<TryInputs>;
}

/** The healed notes whose patch is on main now. A job that was started before a kill goes on in any case. */
async function findTryable(run: SavedRun, log: TryLog, { root, say, waitMs = WAIT_MS }: TryOptions): Promise<Tryable[]> {
  const done = log.read();
  const reviews = new ReviewLog(run.dir).read();
  const step = <T>(action: () => Promise<T>) =>
    work({ log: sayWaits(say), about: { noteId: 'main', role: 'tester' }, waitMs }, async () => ({ output: await action(), summary: null }));
  const found: Tryable[] = [];
  const elsewhere: string[] = [];
  let ours: string | null = null;
  for (const story of readStories(run.lines).filter(({ result }) => result?.verdict === 'healed' && result.patch !== null)) {
    const file = tryFile(root, run.name, story.id);
    if (done?.has(story.id) === true) {
      // Left by a kill just after its line was written.
      rmSync(file, { force: true });
      continue;
    }
    const started = readStarted(file);
    if (started !== null) {
      found.push({ story, inputs: started.inputs });
      continue;
    }
    ours ??= await step(() => readRef('main', undefined));
    const commit = reviews?.get(story.id)?.commit ?? story.commit;
    const patch = { [`probes/${story.id}/removal.patch`]: readPatch(run, story.id) };
    if (!(await step(() => hasFiles(ours!, patch, undefined)))) elsewhere.push(story.id);
    else found.push({ story, inputs: { repo: story.repo, note: story.id, ours: ours!, ...(commit === null ? {} : { commit }) } });
  }
  if (elsewhere.length > 0) say(`left out, main does not have this patch: ${elsewhere.join(', ')}`);
  return found;
}

function readPatch(run: SavedRun, noteId: string): string {
  const file = realpathSync(join(run.dir, 'probes', noteId, 'removal.patch'));
  if (!file.startsWith(run.dir + sep)) throw new Error(`the patch of ${noteId} leads out of the folder of the run`);
  return readFileSync(file, 'utf8');
}

function readStarted(file: string): Started | null {
  return existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as Started) : null;
}

async function tryNote(noteId: string, wanted: Partial<TryInputs>, run: SavedRun, options: TryOptions): Promise<Try> {
  const { root, say, waitMs = WAIT_MS, jobMs = JOB_MS } = options;
  const clocks = new NoteClocks({ workMs: jobMs, waitMs: NOTE_WAIT_MS });
  const { signal } = clocks;
  const step = <T>(action: () => Promise<T>): Promise<T> =>
    work({ log: sayWaits(say), about: { noteId, role: 'tester' }, waitMs, signal, onWait: (waits) => clocks.waits(waits) }, async () => ({
      output: await action(),
      summary: null,
    }));
  let job: string | null = null;
  const finish = (outcome: Pick<Try, 'result' | 'reasons'>, report: TryReport | null): Try => ({
    ...{ time: new Date().toISOString(), noteId, ...outcome, job, commit: wanted.commit ?? null, ours: wanted.ours ?? null, report },
  });
  try {
    if (wanted.commit === undefined) throw new Error('neither the review nor the log names the commit of the project');
    const file = tryFile(root, run.name, noteId);
    const started = readStarted(file) ?? { inputs: checkInputs({ ...wanted, key: randomBytes(8).toString('hex') }), askedAt: null, isAccepted: false, job: null };
    const id = await step(() => startJob(started, file, options, signal));
    const ended = await step(() => waitForJob(id, options, signal));
    job = ended.html_url;
    const report = await step(() => readResult(ended, started.inputs, signal));
    return finish(decideTry(report), report);
  } catch (error) {
    return finish({ result: 'could_not_try', reasons: [errorText(signal.aborted ? signal.reason : error)] }, null);
  } finally {
    clocks.stop();
  }
}

/** Asks GitHub for the job, unless it is there already, and returns its number. Can be called again at any point. */
async function startJob(started: Started, file: string, { pollMs = POLL_MS, findMs = FIND_MS }: TryOptions, signal: AbortSignal): Promise<number> {
  const save = () => saveFile(file, JSON.stringify(started));
  while (started.job === null) {
    const { askedAt, isAccepted, inputs } = started;
    if (askedAt === null || (!isAccepted && Date.now() - Date.parse(askedAt) > findMs && (await findJob(started, signal)) === null)) {
      started.askedAt = new Date().toISOString();
      await save();
      await gh(`${ACTIONS}/workflows/${TRY_WORKFLOW}/dispatches`, { signal, body: { ref: 'main', inputs } });
      started.isAccepted = true;
      await save();
    }
    started.job = await findJob(started, signal);
    if (started.job === null) await sleep(pollMs, undefined, { signal });
    else await save();
  }
  return started.job;
}

/** The name of a job has its key in it. */
async function findJob({ inputs, askedAt }: Started, signal: AbortSignal): Promise<number | null> {
  // A minute earlier, because our clock and that of GitHub can differ.
  const since = `${new Date(Date.parse(askedAt!) - 60_000).toISOString().slice(0, 19)}Z`;
  const query = new URLSearchParams({ event: 'workflow_dispatch', per_page: '100', created: `>=${since}` });
  const { workflow_runs: jobs } = await ghJson<{ workflow_runs: Job[] }>(`${ACTIONS}/workflows/${TRY_WORKFLOW}/runs?${query}`, { signal });
  return jobs.find((one) => one.display_title === `try ${inputs.key}`)?.id ?? null;
}

async function waitForJob(id: number, { pollMs = POLL_MS }: TryOptions, signal: AbortSignal): Promise<Job> {
  for (;;) {
    const job = await ghJson<Job>(`${ACTIONS}/runs/${id}`, { signal });
    if (job.status === 'completed') return job;
    await sleep(pollMs, undefined, { signal });
  }
}

/** The one small file that the job left. It is data from strangers: nothing in it is ever run. */
async function readResult({ id, conclusion }: Job, inputs: TryInputs, signal: AbortSignal): Promise<TryReport> {
  const { artifacts } = await ghJson<{ artifacts: { id: number; name: string; size_in_bytes: number; expired: boolean }[] }>(
    `${ACTIONS}/runs/${id}/artifacts`,
    { signal },
  );
  const artifact = artifacts.find(({ name }) => name === TRY_ARTIFACT);
  if (artifact === undefined || artifact.expired) throw new Error(`the job left no result (it ended as ${conclusion ?? 'unknown'})`);
  const tooLarge = new Error(`the result of the job is too large (${artifact.size_in_bytes} bytes)`);
  if (artifact.size_in_bytes > MAX_REPORT_BYTES) throw tooLarge;
  const zip = await ghBytes(`${ACTIONS}/artifacts/${artifact.id}/zip`, MAX_REPORT_BYTES, signal);
  if (zip === null) throw tooLarge;
  return parseReport(readOnlyFile(zip, TRY_FILE, MAX_REPORT_BYTES), inputs);
}

function describeTries(tries: readonly Try[]): string[] {
  return [
    ...TRY_RESULTS.map((result) => `${result}: ${tries.filter((one) => one.result === result).length}`),
    ...tries.map(({ noteId, result, reasons, report }) => {
      const ran = describeRan(report?.checks ?? []);
      const said = [...reasons, ...(ran.length === 0 ? [] : [`Ran: ${ran.join('; ')}`])];
      return `${noteId}: ${result} (${oneLine(said.join('; '))})`;
    }),
  ];
}
