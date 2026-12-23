import { readFile } from 'node:fs/promises';
import { join, relative } from 'node:path';
import {
  agentStep,
  createOmega,
  createWorkflowCheckpointer,
  defineWorkflow,
  inputStep,
  outputStep,
  tool,
  toolStep,
  WORKFLOW_CHECKPOINT_RUNNING_METADATA_KEY,
  workflowEdge,
  workflowRunStoreToolJournal,
} from '@future-agi/omega-core';
import type {
  AgentWorkflowCondition,
  AgentWorkflowEdge,
  JsonObject,
  JsonValue,
  WorkflowRunRecord,
  WorkflowRunStore,
} from '@future-agi/omega-core';
import { asPlainText, merge, publish } from './gatekeeper.ts';
import type { Proposal, Publication } from './gatekeeper.ts';
import { readCurrentVersion, readHelperVersion, readIssue, readPublishDates, readSource } from './historian.ts';
import type { LinkedIssue, Source } from './historian.ts';
import type { NightLog } from './night-log.ts';
import type { Note } from './notes.ts';
import { mixRuns, repairProbe, retryProbe, saveFile, writeProbe } from './prover.ts';
import { createReader, parseReading, readerPrompt, TirionModelProvider } from './reader.ts';
import type { Reading } from './reader.ts';
import { writeRemovalPatch } from './remover.ts';
import { readGate, waitForGate } from './sonar.ts';
import type { GateResult } from './sonar.ts';
import { versionsFile } from './state.ts';
import { askTirion } from './tirion.ts';
import { decideFromFacts, decideVerdict, sortTested } from './verdict.ts';
import type { Decision, InstallWay, IssueFacts, ProbeExitCodes, Tested } from './verdict.ts';
import { testVersions } from './version-tests.ts';
import type { Attempt } from './version-tests.ts';
import { planVersions } from './versions.ts';
import type { VersionPick, VersionPlan } from './versions.ts';
import { NoteClocks, WaitError } from './waiting.ts';
import { errorText, work } from './work.ts';

export interface CrewContext {
  /** The project folder. */
  root: string;
  /** Name of this run. It is in the name of every branch the run makes. */
  run: string;
  /** The folder of this run, which gets the probes and patches. In our own repo they go to `probes/`. */
  runDir: string;
  /** A temp folder outside the project, so that Tirion never works inside this repo. */
  workDir: string;
  store: WorkflowRunStore;
  log: NightLog;
  /** How long to wait before a limit or the network is tried again. */
  waitMs: number;
  /** Working time for one note. Waiting does not count. */
  noteMs: number;
  /** All the waiting one note may do, for limits and the network together. */
  noteWaitMs: number;
  /** How often to look for a SonarQube result, and for how long. */
  gate: { pollMs: number; limitMs: number };
  /** Marks the pull requests of a rehearsal. */
  rehearsal?: boolean;
  /** Ends the note at once, for the hard limit of the run. */
  signal?: AbortSignal;
  /** Called when the note starts to wait for a limit or the network, and when it goes on. */
  onWait?: (waits: boolean) => void;
}

export interface NoteResult extends Decision {
  /** The saved removal patch, from the project folder. */
  patch: string | null;
  /** What the Remover said, or why there is no patch. */
  remarks: string | null;
  /** What became of the pull request. Null when the note is not healed. */
  gate: GateOutcome | null;
  /** The one repair of a probe that could not tell. Null when there was none, and absent in logs from before it existed. */
  secondTry?: SecondTry | null;
  /** Every version the last probe ran on, from low to high. Absent when there was no probe, and in old logs. */
  tested?: Tested[];
  /** For `update_first`: the lowest newer version that was tested and does not have the bug. */
  updateTo?: string | null;
  /** For `still_broken`: how many newer versions the limit left out. Absent when there are none. */
  newerNotTested?: number;
}

export interface SecondTry {
  first: ProbeExitCodes;
  /** Null when the repair changed nothing, so that there was nothing to judge again. */
  second: ProbeExitCodes | null;
  /** What Tirion said about the repair, or why it did not work. */
  says: string;
}

export interface GateOutcome {
  pull: number | null;
  url: string | null;
  /** The commit that has to pass. */
  commit: string | null;
  merged: boolean;
  /** Why it was merged, or why not. */
  says: string;
  /** There was no complete result in time, and one can still come. */
  isLate: boolean;
}

/** What an earlier run has of a note, so that it can start at the Judge. */
export interface SavedProbe {
  probe: string;
  /** What the Reader answered then. */
  reading: string;
  /** The commit the note was read at then. Null for the default branch. */
  commit: string | null;
  /** The versions the project had at that commit, and what they were read from. */
  current: string;
  extraPackages: Record<string, string>;
  currentFrom: Record<string, string>;
  /** The probe has had its one repair, or the try at one. */
  hadRepair: boolean;
}

interface Published {
  /** Null when main already had the files, or when there was a problem. */
  publication: Publication | null;
  problem: string | null;
}

/** What each step leaves for the later ones. Omega saves it in the checkpoint. */
interface Outputs {
  issue: { issue: LinkedIssue; source: Source; readerPrompt: string };
  versions: {
    facts: IssueFacts;
    reading: Reading;
    /** Set when the note is decided without a probe. */
    decision: Decision | null;
    versions: VersionPlan | null;
    extraPackages: Record<string, string>;
    /** What each package's current version was read from. */
    currentFrom: Record<string, string>;
  };
  prover: { probe: string };
  /** Instead of the Prover, when an earlier run has the probe. */
  saved_probe: { probe: string };
  judge: Judged & { repairIsDue: boolean };
  second_try: { probe: string | null; says: string };
  judge_again: Judged;
  remover: { patch: string | null; remarks: string };
  publish: Published;
  check: GateResult;
  repair: { probe: string | null; problem: string | null };
  rejudge: Judged;
  publish_again: Published;
  check_again: GateResult;
  merge: { problem: string | null };
}
type ToolStepName = keyof Outputs;

interface Judged {
  decision: Decision;
  /** The two versions that say most. The rest of this is about them, except `tested`. */
  versions: VersionPick;
  exitCodes: ProbeExitCodes;
  install: InstallWay;
  /** What the first run on each of the two printed. */
  said: { old: string; current: string };
  updateTo: string | null;
  newerNotTested: number;
  /** Every version that was tried. */
  tested: Tested[];
}

/** npm can say a lot. The log has all of it. */
const MAX_PROBLEM = 300;

const READER_MS = 5 * 60_000;
const PROVER_MS = 10 * 60_000;
const REMOVER_MS = 10 * 60_000;

/**
 * Runs one note's workflow, or continues it from the last saved step. With a saved probe there is no Reader and no
 * Prover before the Judge.
 */
export async function runNote(note: Note, context: CrewContext, saved: SavedProbe | null = null): Promise<NoteResult> {
  const { root, workDir, store, log } = context;
  const clocks = new NoteClocks({ workMs: context.noteMs, waitMs: context.noteWaitMs, signal: context.signal });
  const { signal } = clocks;
  const probeFile = join(context.runDir, 'probes', note.id, 'probe.mjs');
  const patchFile = join(context.runDir, 'probes', note.id, 'removal.patch');

  const onWait = (waits: boolean) => {
    clocks.waits(waits);
    context.onWait?.(waits);
  };
  let working: Promise<unknown> = Promise.resolve();
  /** Does one step of this note. */
  const workOn = <T>(role: string, action: () => Promise<{ output: T; summary: JsonValue }>): Promise<T> => {
    const step = work({ log, about: { noteId: note.id, role }, waitMs: context.waitMs, signal, onWait }, action);
    working = Promise.allSettled([working, step]);
    return step;
  };

  const step = <Name extends ToolStepName>(
    name: Name,
    role: string,
    action: (done: Outputs & { reader: string }) => Promise<{ output: Outputs[Name]; summary: JsonValue }>,
  ) =>
    toolStep(
      name,
      tool({
        name: `castoff_${name}`,
        description: `${role} step`,
        inputSchema: { type: 'object' },
        // A step that was killed half way starts again. Each one replaces its own files as a whole.
        annotations: { idempotent: true },
        execute: async (nodes: JsonObject) => {
          const outputs = Object.entries(nodes as Record<string, { content?: JsonValue } | null>);
          const done = Object.fromEntries(outputs.map(([id, output]) => [id, output?.content]));
          return (await workOn(role, () => action(done as unknown as Outputs & { reader: string }))) as unknown as JsonObject;
        },
      }),
      { inputFrom: 'nodes' },
    );

  const judge = async ({ facts, reading, versions, extraPackages }: Outputs['versions'], probe: string) => {
    const request = { packageName: reading.packageName!, extraPackages, probe };
    const file = versionsFile(root, context.run, note.id, probe);
    const done = JSON.parse(await readFile(file, 'utf8').catch(() => '[]')) as Attempt[];
    const onAttempt = async (attempt: Attempt) => {
      done.push(attempt);
      await saveFile(file, JSON.stringify(done));
      const { version, install, exitCodes, problem, said } = attempt;
      const about = { noteId: note.id, role: 'judge' };
      if (exitCodes === null) log.write({ ...about, event: 'install_failed', result: { version, install, problem } });
      else log.write({ ...about, event: 'version_tested', result: { version, install, exitCodes, said } });
    };
    const attempts = await testVersions(request, versions!, { parentDir: workDir, signal, done: [...done], onAttempt });
    const { verdict, reason, ...judged } = decideVerdict(facts, attempts, versions!.current, versions!.above);
    const saidOn = (version: string) => attempts.find((one) => one.version === version && one.install === judged.install)?.said ?? '';
    const output: Judged = {
      decision: { verdict, reason },
      ...judged,
      said: { old: saidOn(judged.versions.old), current: saidOn(judged.versions.current) },
      tested: sortTested(attempts).map(({ version, install, exitCodes, problem }) => ({
        ...{ version, install, exitCodes, problem: problem?.slice(0, MAX_PROBLEM) ?? null },
      })),
    };
    const { decision, ...rest } = output;
    return { output, summary: { ...decision, ...rest } as unknown as JsonValue };
  };

  /** The verdict was proved before these steps, so a problem in one is reported and does not change it. */
  const orProblem = async <T extends { problem: string | null }>(action: () => Promise<T>, failed: Omit<T, 'problem'>) => {
    try {
      const output = await action();
      return { output, summary: { ...output } as unknown as JsonValue };
    } catch (error) {
      if (error instanceof WaitError || signal.aborted) throw error;
      const output = { ...failed, problem: errorText(error) } as T;
      return { output, summary: { ...output } as unknown as JsonValue };
    }
  };

  const publishNote = (done: Outputs, probe: string) =>
    orProblem<Published>(
      async () => ({ publication: await publish(await proposalFor(note, context, done, { probe, patchFile }), signal), problem: null }),
      { publication: null },
    );

  const checkGate = async ({ publication }: Published) => {
    const { pull, commit } = publication!;
    const output = await waitForGate(pull, commit, { ...context.gate, signal });
    return { output, summary: { pull, commit, ...output } };
  };

  const reader = createReader();
  const probeStep = saved === null ? 'prover' : 'saved_probe';
  const workflow = defineWorkflow({
    id: 'castoff-note',
    name: 'Castoff note',
    steps: [
      inputStep('note'),
      step('issue', 'historian', async () => {
        const issue = await readIssue(note.url, signal);
        const source = await readSource(note, signal, saved?.commit);
        const { kind, state, stateReason, merged, openedAt, fixedAt } = issue;
        return {
          output: { issue, source, readerPrompt: saved === null ? readerPrompt(note, issue, source) : '' },
          summary: { kind, state, stateReason, merged, openedAt, fixedAt, commit: source.commit },
        };
      }),
      ...(saved === null ? [agentStep('reader', reader, { inputFrom: 'nodes.issue.content.readerPrompt' })] : []),
      step('versions', 'historian', async ({ issue: { issue, source }, reader: answer }) => {
        const reading = parseReading(saved?.reading ?? answer);
        const output = await lookUpVersions({ repo: note.repo, issue, source, reading, saved }, signal);
        const { versions, extraPackages, currentFrom, decision } = output;
        const { below = [], above = [], ...firstTwo } = versions ?? {};
        const summary = { packageName: reading.packageName, versions: firstTwo, more: { below, above }, extraPackages, currentFrom };
        // The log of a recheck has these too, so that it can be rechecked itself.
        const before = saved === null ? {} : { reading: saved.reading, hadRepair: saved.hadRepair };
        return { output, summary: { ...summary, ...before, decision: decision && { ...decision } } };
      }),
      saved === null
        ? step('prover', 'prover', async ({ issue: { issue }, versions: { reading } }) => {
            const subject = { ...reading, packageName: reading.packageName!, issue };
            const probe = await writeProbe(subject, probeFile, { workDir, timeoutMs: PROVER_MS, signal });
            return { output: { probe }, summary: relative(root, probeFile) };
          })
        : step('saved_probe', 'judge', async () => {
            await saveFile(probeFile, saved.probe);
            return { output: { probe: saved.probe }, summary: relative(root, probeFile) };
          }),
      step('judge', 'judge', async (done) => {
        const { output, summary } = await judge(done.versions, firstProbe(done));
        const repairIsDue = output.decision.verdict === 'could_not_tell' && saved?.hadRepair !== true;
        return { output: { ...output, repairIsDue }, summary };
      }),
      step('second_try', 'prover', async (done) => {
        const { issue: { issue }, versions: { reading, versions }, judge: { said } } = done;
        const probe = firstProbe(done);
        const subject = { ...reading, packageName: reading.packageName!, issue };
        const { old, current, below, above } = versions!;
        const { runA, printed } = mixRuns(said, [old, current, ...below, ...above]);
        const tell = (repaired: string | null, says: string) => ({
          output: { probe: repaired, says },
          summary: { secondTry: true, changed: repaired !== null, runA, says },
        });
        try {
          const job = { subject, probe, printed, file: probeFile };
          const repair = await retryProbe(job, { workDir, timeoutMs: PROVER_MS, signal });
          return tell(repair.probe, repair.answer);
        } catch (error) {
          if (error instanceof WaitError || signal.aborted) throw error;
          // The first verdict stands: the probe could not tell.
          return tell(null, `the repair did not work: ${errorText(error)}`);
        }
      }),
      step('judge_again', 'judge', ({ versions, second_try: { probe } }) => judge(versions, probe!)),
      step('remover', 'remover', async ({ issue: { source }, versions: { reading } }) => {
        const job = { note, source: source.text, bug: reading.bug, patchFile };
        try {
          const remarks = await writeRemovalPatch(job, { workDir, timeoutMs: REMOVER_MS, signal });
          const output = { patch: relative(root, patchFile), remarks };
          return { output, summary: output };
        } catch (error) {
          if (error instanceof WaitError || signal.aborted) throw error;
          // The verdict was proved before this, so a failed patch does not change it.
          const output = { patch: null, remarks: `no patch: ${errorText(error)}` };
          return { output, summary: output };
        }
      }),
      step('publish', 'gatekeeper', (done) => publishNote(done, lastProbe(done))),
      step('check', 'gatekeeper', ({ publish: published }) => checkGate(published)),
      step('repair', 'prover', (done) =>
        orProblem<Outputs['repair']>(
          async () => {
            const job = { probe: lastProbe(done), problems: done.check.problems, file: probeFile };
            return { probe: await repairProbe(job, { workDir, timeoutMs: PROVER_MS, signal }), problem: null };
          },
          { probe: null },
        ),
      ),
      // The version that showed the bug comes first now, which is all that a good repair needs.
      step('rejudge', 'judge', (done) => {
        const versions = { ...done.versions.versions!, old: lastJudged(done).versions.old };
        return judge({ ...done.versions, versions }, done.repair.probe!);
      }),
      step('publish_again', 'gatekeeper', (done) => publishNote(done, done.repair.probe!)),
      step('check_again', 'gatekeeper', ({ publish_again: published }) => checkGate(published)),
      step('merge', 'gatekeeper', ({ publish: first, publish_again: second }) =>
        orProblem<Outputs['merge']>(async () => {
          await merge((second?.publication ?? first.publication)!, signal);
          return { problem: null };
        }, {}),
      ),
      outputStep('result'),
    ],
    edges: [
      workflowEdge('note', 'issue'),
      ...(saved === null ? [workflowEdge('issue', 'reader'), workflowEdge('reader', 'versions')] : [workflowEdge('issue', 'versions')]),
      ...either('versions', { path: 'output.content.decision', truthy: true }, 'result', probeStep),
      workflowEdge(probeStep, 'judge'),
      workflowEdge('judge', 'remover', { condition: { path: 'output.content.decision.verdict', equals: 'healed' } }),
      workflowEdge('judge', 'second_try', { condition: { path: 'output.content.repairIsDue', truthy: true } }),
      workflowEdge('judge', 'result', { kind: 'fallback' }),
      ...either('second_try', { path: 'output.content.probe', truthy: true }, 'judge_again', 'result'),
      ...either('judge_again', { path: 'output.content.decision.verdict', equals: 'healed' }, 'remover', 'result'),
      workflowEdge('remover', 'publish'),
      ...either('publish', { path: 'output.content.publication', truthy: true }, 'check', 'result'),
      workflowEdge('check', 'merge', { condition: { path: 'output.content.status', equals: 'passed' } }),
      workflowEdge('check', 'repair', { condition: { path: 'output.content.status', equals: 'failed' } }),
      workflowEdge('check', 'result', { condition: { path: 'output.content.status', equals: 'missing' } }),
      workflowEdge('check', 'result', { id: 'check-blocked', condition: { path: 'output.content.status', equals: 'blocked' } }),
      ...either('repair', { path: 'output.content.probe', truthy: true }, 'rejudge', 'result'),
      ...either('rejudge', { path: 'output.content.decision.verdict', equals: 'healed' }, 'publish_again', 'result'),
      ...either('publish_again', { path: 'output.content.publication', truthy: true }, 'check_again', 'result'),
      ...either('check_again', { path: 'output.content.status', equals: 'passed' }, 'merge', 'result'),
      workflowEdge('merge', 'result'),
    ],
  });

  const model = new TirionModelProvider((prompt, stop) =>
    workOn('reader', async () => {
      const answer = await askTirion(prompt, { workDir, timeoutMs: READER_MS, signal: stop ?? signal });
      return { output: answer, summary: answer };
    }),
  );
  const journal = workflowRunStoreToolJournal(store, note.id);
  const app = createOmega({
    providers: [model],
    agents: [reader],
    autoTracing: false,
    modelRetry: false,
    ...(journal === undefined ? {} : { journal }),
  });

  try {
    // When the signal aborts, Omega returns at once and leaves the step behind. That one has to stop what it started,
    // clean up and log its end before the note is over.
    await app
      .runWorkflow(workflow, { ...note }, { threadId: note.id, checkpointer: createWorkflowCheckpointer({ store }), signal })
      .finally(() => working);
    const result = await savedResult(store, note.id);
    return result ?? failure('the workflow stopped without a result');
  } catch (error) {
    return failure(errorText(error));
  } finally {
    clocks.stop();
  }
}

/** Two edges out of a step: one when the condition holds, the other when it does not. */
function either(from: string, condition: AgentWorkflowCondition, then: string, otherwise: string): AgentWorkflowEdge[] {
  return [workflowEdge(from, then, { condition }), workflowEdge(from, otherwise, { condition: { ...condition, not: true } })];
}

/** From the Prover, or from the run that is rechecked. */
function firstProbe({ prover, saved_probe: saved }: Partial<Outputs>): string {
  return (prover ?? saved)!.probe;
}

/** The probe that gave the verdict: the repaired one when there was a second try. */
function lastProbe(done: Outputs): string {
  return done.second_try?.probe ?? firstProbe(done);
}

function lastJudged({ judge, judge_again: again }: Partial<Outputs>): Judged {
  return (again ?? judge)!;
}

/** The pull request for a healed note. Links in it are code, so that no one else's issue gets a mention. */
async function proposalFor(
  note: Note,
  { run, rehearsal = false }: Pick<CrewContext, 'run' | 'rehearsal'>,
  done: Outputs,
  { probe, patchFile }: { probe: string; patchFile: string },
): Promise<Proposal> {
  const { issue: { source }, versions: { reading, currentFrom }, remover } = done;
  const { said, versions } = lastJudged(done);
  const files: Record<string, string> = { [`probes/${note.id}/probe.mjs`]: probe };
  if (remover.patch !== null) files[`probes/${note.id}/removal.patch`] = await readFile(patchFile, 'utf8');
  const code = (text: string) => `\`${text.replaceAll('`', "'")}\``;
  const name = reading.packageName!;
  const body = [
    `A probe shows that a workaround in ${code(note.repo)} is not needed any more.`,
    [
      `- File: ${code(note.path)}, read at commit ${code(source.commit)}`,
      `- Linked bug: ${code(note.url)}`,
      `- Old version, ${code(`${name} ${versions.old}`)}: the bug is there, three times out of three`,
      `- Current version, ${code(`${name} ${versions.current}`)}: the bug is gone, three times out of three. Read from ${code(currentFrom[name]!)}`,
      ...(done.second_try === undefined ? [] : ['- This is the second try: the first probe could not tell, and was repaired once']),
      "- **The project's own tests were not run.** The probe is about the package, not about the patch.",
    ].join('\n'),
    `What the probe printed on the old version:\n\n${asPlainText(said.old)}`,
    `What it printed on the current version:\n\n${asPlainText(said.current)}`,
    `What the Remover said about the patch. Nobody has checked it:\n\n${asPlainText(remover.remarks)}`,
  ];
  const title = `${rehearsal ? 'Rehearsal: add' : 'Add'} probe and patch for ${note.id}`;
  return { branch: `castoff/${run}/${note.id}`, files, title, body: body.join('\n\n') };
}

interface VersionQuestion {
  repo: string;
  issue: LinkedIssue;
  source: Source;
  reading: Reading;
  saved: SavedProbe | null;
}

async function lookUpVersions({ repo, issue, source, reading, saved }: VersionQuestion, signal: AbortSignal): Promise<Outputs['versions']> {
  const { kind, state, stateReason, merged } = issue;
  const facts = { kind, state, stateReason, merged, link: reading.link, cannotTest: reading.cannotTest };
  const decided = decideFromFacts(facts);
  if (decided !== null) return { facts, reading, decision: decided, versions: null, extraPackages: {}, currentFrom: {} };

  const packageName = reading.packageName!;
  const plan = async (current: string) => {
    const dates = { openedAt: issue.openedAt, fixedAt: issue.fixedAt! };
    return planVersions(await readPublishDates(packageName, signal), dates, current);
  };
  if (saved !== null) {
    const { extraPackages, currentFrom } = saved;
    return { facts, reading, decision: null, versions: await plan(saved.current), extraPackages, currentFrom };
  }

  const exact: Record<string, string> = {};
  const currentFrom: Record<string, string> = {};
  for (const name of [packageName, ...reading.extraPackages]) {
    let current = await readCurrentVersion(repo, source, name, signal);
    const isNamed = source.manifests.some(({ wanted }) => Object.hasOwn(wanted, name));
    // Never for the package under test: a guess there would say something about another version than the project uses.
    if ('problem' in current && name !== packageName && !isNamed) current = await readHelperVersion(name, signal);
    if ('problem' in current) {
      const untestable = { ...facts, cannotTest: current.problem };
      return { facts: untestable, reading, decision: decideFromFacts(untestable), versions: null, extraPackages: {}, currentFrom };
    }
    exact[name] = current.version;
    currentFrom[name] = current.from;
  }
  const { [packageName]: current, ...extraPackages } = exact;
  return { facts, reading, decision: null, versions: await plan(current!), extraPackages, currentFrom };
}

/** The newest saved run of a note, if it has one. */
export async function savedRun(store: WorkflowRunStore, noteId: string): Promise<WorkflowRunRecord | undefined> {
  return (await store.listByThread!(noteId, { limit: 1 }))[0];
}

/** The result of a finished note. Null when it was never started or was stopped half way. */
export async function savedResult(store: WorkflowRunStore, noteId: string): Promise<NoteResult | null> {
  const record = await savedRun(store, noteId);
  if (record === undefined || record.metadata?.[WORKFLOW_CHECKPOINT_RUNNING_METADATA_KEY] !== undefined) return null;
  if (record.status === 'succeeded') {
    const outputs = record.run.steps.map(({ nodeId, output }) => [nodeId, (output as { content?: JsonValue } | undefined)?.content]);
    return collectResult(Object.fromEntries(outputs) as Partial<Outputs>);
  }
  const failed = record.run.steps.findLast((step) => step.status === 'failed');
  if (failed !== undefined) return failure(`${failed.nodeId}: ${failed.error}`);
  // It ended between two steps, such as when its time ran out there. Then only the run as a whole has the reason.
  const { error } = Object(record.run.output) as { error?: unknown };
  return failure(typeof error === 'string' ? error : `the workflow ${record.status}`);
}

function collectResult(done: Partial<Outputs>): NoteResult {
  const judged = done.versions?.decision ? undefined : lastJudged(done);
  const decision = done.versions?.decision ?? judged!.decision;
  const { patch = null, remarks = null } = done.remover ?? {};
  const tried = judged === undefined ? {} : { tested: judged.tested, updateTo: judged.updateTo };
  const leftOut = judged !== undefined && judged.newerNotTested > 0 ? { newerNotTested: judged.newerNotTested } : {};
  return { ...decision, patch, remarks, gate: gateOutcome(done), secondTry: secondTryOf(done), ...tried, ...leftOut };
}

function secondTryOf({ judge, second_try: repair, judge_again: again }: Partial<Outputs>): SecondTry | null {
  if (repair === undefined) return null;
  return { first: judge!.exitCodes, second: again?.exitCodes ?? null, says: repair.says };
}

function gateOutcome(done: Partial<Outputs>): GateOutcome | null {
  if (done.publish === undefined) return null;
  const publication = done.publish_again?.publication ?? done.publish.publication;
  const merged = done.merge !== undefined && done.merge.problem === null;
  const { pull = null, url = null, commit = null } = publication ?? {};
  const isLate = !merged && (done.check_again ?? done.check)?.status === 'missing';
  return { pull, url, commit, merged, says: explainGate(done, publication), isLate };
}

/** Looks again at a pull request that had no complete result in time, and merges it when everything passed after all. */
export async function finishLatePull(noteId: string, late: GateOutcome, log: NightLog): Promise<GateOutcome> {
  const { pull, url, commit } = late as { pull: number; url: string; commit: string };
  try {
    const result = await readGate(pull, commit);
    if (result === null) return late;
    const merged = result.status === 'passed';
    if (merged) await merge({ pull, url, commit });
    const says = merged
      ? `merged, after SonarQube and the GitHub checks passed commit ${commit.slice(0, 7)}, later than expected`
      : `a late result: ${result.problems.join('; ')}`;
    const gate = { ...late, merged, says, isLate: false };
    log.write({ noteId, role: 'gatekeeper', event: 'late_result', result: gate });
    return gate;
  } catch (error) {
    // It stays open, and is looked at again later.
    log.write({ noteId, role: 'gatekeeper', event: 'held_up', result: errorText(error) });
    return late;
  }
}

function explainGate(done: Partial<Outputs>, publication: Publication | null): string {
  const { publish: first, check, repair, rejudge, publish_again: second, check_again: again, merge: end } = done;
  if (first!.problem !== null) return `the pull request could not be opened: ${first!.problem}`;
  if (publication === null) return 'main already has this probe and patch';
  const commit = publication.commit.slice(0, 7);
  if (end?.problem === null) return `merged, after SonarQube and the GitHub checks passed commit ${commit}`;
  if (end !== undefined) return `everything passed, but it could not be merged: ${end.problem}`;
  const { status, problems } = again ?? check!;
  if (status === 'missing') return `there was no complete result for commit ${commit} in time`;
  if (status === 'blocked') return `SonarQube passed it, but ${problems.join('; ')}`;
  const why = `SonarQube failed it (${problems.join('; ')})`;
  if (again !== undefined) return `${why}, also after one repair`;
  if (repair!.probe === null) return `${why}, and the repair did not work: ${repair!.problem}`;
  if (rejudge!.decision.verdict !== 'healed') return `${why}, and the repaired probe gives ${rejudge!.decision.verdict}`;
  return `${why}, and the repaired probe could not be pushed: ${second!.problem}`;
}

function failure(reason: string): NoteResult {
  return { verdict: 'error', reason, patch: null, remarks: null, gate: null, secondTry: null };
}
