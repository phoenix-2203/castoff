import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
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
import type { JsonObject, JsonValue, WorkflowRunRecord, WorkflowRunStore } from '@future-agi/omega-core';
import { readCurrentVersion, readIssue, readPublishDates, readSource } from './historian.ts';
import type { LinkedIssue, Source } from './historian.ts';
import { runBothVersions } from './judge.ts';
import type { NightLog } from './night-log.ts';
import type { Note } from './notes.ts';
import { writeProbe } from './prover.ts';
import { createReader, parseReading, readerPrompt, TirionModelProvider } from './reader.ts';
import type { Reading } from './reader.ts';
import { writeRemovalPatch } from './remover.ts';
import { askTirion } from './tirion.ts';
import { decideFromFacts, decideVerdict } from './verdict.ts';
import type { Decision, IssueFacts } from './verdict.ts';
import { pickVersions } from './versions.ts';
import type { VersionPick } from './versions.ts';
import { NoteClock, WaitError } from './waiting.ts';

export interface CrewContext {
  /** The project folder, where `probes/` is. */
  root: string;
  /** A temp folder outside the project, so that Tirion never works inside this repo. */
  workDir: string;
  store: WorkflowRunStore;
  log: NightLog;
  /** How long to wait before a limit or the network is tried again. */
  waitMs: number;
  /** Working time for one note. Waiting does not count. */
  noteMs: number;
}

export interface NoteResult extends Decision {
  /** The saved removal patch, from the project folder. */
  patch: string | null;
  /** What the Remover said, or why there is no patch. */
  remarks: string | null;
}

/** What each step leaves for the later ones. Omega saves it in the checkpoint. */
interface Outputs {
  issue: { issue: LinkedIssue; source: Source; readerPrompt: string };
  versions: {
    facts: IssueFacts;
    reading: Reading;
    /** Set when the note is decided without a probe. */
    decision: Decision | null;
    versions: VersionPick | null;
    extraPackages: Record<string, string>;
    /** What each package's current version was read from. */
    currentFrom: Record<string, string>;
  };
  prover: { probe: string };
  judge: { decision: Decision };
  remover: { decision: Decision; patch: string | null; remarks: string };
}
type ToolStepName = keyof Outputs;

const READER_MS = 5 * 60_000;
const PROVER_MS = 10 * 60_000;
const REMOVER_MS = 10 * 60_000;

/** Runs one note's workflow, or continues it from the last saved step. */
export async function runNote(note: Note, context: CrewContext): Promise<NoteResult> {
  const { root, workDir, store, log } = context;
  const clock = new NoteClock(context.noteMs);
  const { signal } = clock;
  const probeDir = join('probes', note.id);

  /** Logs a step, and tries it again after a wait when a limit or the network stopped it. */
  const work = async <T>(role: string, action: () => Promise<{ output: T; summary: JsonValue }>): Promise<T> => {
    const about = { noteId: note.id, role };
    log.write({ ...about, event: 'step_start' });
    for (;;) {
      try {
        const { output, summary } = await action();
        log.write({ ...about, event: 'step_done', result: summary });
        return output;
      } catch (error) {
        if (error instanceof WaitError && !signal.aborted) {
          log.write({ ...about, event: 'held_up', result: error.message });
          clock.stop();
          await log.wait(error.reason, () => sleep(context.waitMs), about);
          clock.start();
          continue;
        }
        log.write({ ...about, event: 'step_failed', result: errorText(error) });
        throw error;
      }
    }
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
          return (await work(role, () => action(done as unknown as Outputs & { reader: string }))) as unknown as JsonObject;
        },
      }),
      { inputFrom: 'nodes' },
    );

  const reader = createReader();
  const workflow = defineWorkflow({
    id: 'castoff-note',
    name: 'Castoff note',
    steps: [
      inputStep('note'),
      step('issue', 'historian', async () => {
        const issue = await readIssue(note.url, signal);
        const source = await readSource(note, signal);
        const { kind, state, stateReason, merged, fixedAt } = issue;
        return {
          output: { issue, source, readerPrompt: readerPrompt(note, issue, source) },
          summary: { kind, state, stateReason, merged, fixedAt, commit: source.commit },
        };
      }),
      agentStep('reader', reader, { inputFrom: 'nodes.issue.content.readerPrompt' }),
      step('versions', 'historian', async ({ issue: { issue, source }, reader: answer }) => {
        const output = await lookUpVersions(note.repo, issue, source, parseReading(answer), signal);
        const { reading, versions, extraPackages, currentFrom, decision } = output;
        const summary = { packageName: reading.packageName, versions: { ...versions }, extraPackages, currentFrom };
        return { output, summary: { ...summary, decision: decision && { ...decision } } };
      }),
      step('prover', 'prover', async ({ issue: { issue }, versions: { reading } }) => {
        const file = join(probeDir, 'probe.mjs');
        const subject = { ...reading, packageName: reading.packageName!, issue };
        const probe = await writeProbe(subject, join(root, file), { workDir, timeoutMs: PROVER_MS, signal });
        return { output: { probe }, summary: file };
      }),
      step('judge', 'judge', async ({ versions: { facts, reading, versions, extraPackages }, prover: { probe } }) => {
        const request = { packageName: reading.packageName!, extraPackages, probe };
        const runs = await runBothVersions(request, versions!, { parentDir: workDir, signal });
        const decision = decideVerdict(facts, {
          old: runs.old.map((run) => run.exitCode),
          current: runs.current.map((run) => run.exitCode),
        });
        const said = { old: runs.old[0]!.output.trim(), current: runs.current[0]!.output.trim() };
        return { output: { decision }, summary: { ...decision, said } };
      }),
      step('remover', 'remover', async ({ issue: { source }, versions: { reading }, judge: { decision } }) => {
        const file = join(probeDir, 'removal.patch');
        const job = { note, source: source.text, bug: reading.bug, patchFile: join(root, file) };
        try {
          const remarks = await writeRemovalPatch(job, { workDir, timeoutMs: REMOVER_MS, signal });
          return { output: { decision, patch: file, remarks }, summary: { patch: file, remarks } };
        } catch (error) {
          if (error instanceof WaitError || signal.aborted) throw error;
          // The verdict was proved before this, so a failed patch does not change it.
          const remarks = `no patch: ${errorText(error)}`;
          return { output: { decision, patch: null, remarks }, summary: { patch: null, remarks } };
        }
      }),
      outputStep('result'),
    ],
    edges: [
      workflowEdge('note', 'issue'),
      workflowEdge('issue', 'reader'),
      workflowEdge('reader', 'versions'),
      workflowEdge('versions', 'prover', { condition: { path: 'output.content.decision', truthy: false } }),
      workflowEdge('versions', 'result', { condition: { path: 'output.content.decision', truthy: true } }),
      workflowEdge('prover', 'judge'),
      workflowEdge('judge', 'remover', { condition: { path: 'output.content.decision.verdict', equals: 'healed' } }),
      workflowEdge('judge', 'result', { condition: { path: 'output.content.decision.verdict', equals: 'healed', not: true } }),
      workflowEdge('remover', 'result'),
    ],
  });

  const model = new TirionModelProvider((prompt, stop) =>
    work('reader', async () => {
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
    await app.runWorkflow(workflow, { ...note }, {
      threadId: note.id,
      checkpointer: createWorkflowCheckpointer({ store }),
      signal,
    });
    const result = await savedResult(store, note.id);
    return result ?? failure('the workflow stopped without a result');
  } catch (error) {
    return failure(errorText(error));
  } finally {
    clock.stop();
  }
}

async function lookUpVersions(
  repo: string,
  issue: LinkedIssue,
  source: Source,
  reading: Reading,
  signal: AbortSignal,
): Promise<Outputs['versions']> {
  const { kind, state, stateReason, merged } = issue;
  const facts = { kind, state, stateReason, merged, link: reading.link, cannotTest: reading.cannotTest };
  const decided = decideFromFacts(facts);
  if (decided !== null) return { facts, reading, decision: decided, versions: null, extraPackages: {}, currentFrom: {} };

  const packageName = reading.packageName!;
  const exact: Record<string, string> = {};
  const currentFrom: Record<string, string> = {};
  for (const name of [packageName, ...reading.extraPackages]) {
    const current = await readCurrentVersion(repo, source, name, signal);
    if ('problem' in current) {
      const untestable = { ...facts, cannotTest: current.problem };
      return { facts: untestable, reading, decision: decideFromFacts(untestable), versions: null, extraPackages: {}, currentFrom };
    }
    exact[name] = current.version;
    currentFrom[name] = current.from;
  }
  const { [packageName]: current, ...extraPackages } = exact;
  const versions = pickVersions(await readPublishDates(packageName, signal), issue.fixedAt!, current!);
  return { facts, reading, decision: null, versions, extraPackages, currentFrom };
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
    const { content } = record.run.output as unknown as { content: Partial<Outputs['remover']> & { decision: Decision } };
    return { ...content.decision, patch: content.patch ?? null, remarks: content.remarks ?? null };
  }
  const failed = record.run.steps.findLast((step) => step.status === 'failed');
  return failure(failed === undefined ? `the workflow ${record.status}` : `${failed.nodeId}: ${failed.error}`);
}

function failure(reason: string): NoteResult {
  return { verdict: 'error', reason, patch: null, remarks: null };
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
