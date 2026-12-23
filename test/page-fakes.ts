import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { Review } from '../src/review-log.ts';
import type { Try } from '../src/try-log.ts';

export const COMMIT = 'a'.repeat(40);

export interface PageRunNote {
  id: string;
  /** Without one the note was cut off. */
  verdict?: string;
  repo?: string;
  path?: string;
  url?: string;
  /** More of the verdict line. */
  result?: object;
  /** What the Reviewer found against the patch. An empty list makes it ready. Without it there is no review. */
  against?: string[];
  tried?: Pick<Try, 'result' | 'reasons'> & Partial<Try>;
}

export const gate = (pull: number, extra: object = {}) => ({
  ...{ pull, url: `https://github.com/phoenix-2203/castoff/pull/${pull}`, commit: 'c1', merged: true, says: 'merged', isLate: false },
  ...extra,
});

/** Writes the logs of a run whose notes start 20 minutes after each other. */
export function writeRun(root: string, name: string, notes: readonly PageRunNote[], { stops = true } = {}): void {
  const dir = join(root, 'runs', name);
  mkdirSync(dir, { recursive: true });
  const start = Date.parse('2026-12-22T22:30:00.000Z');
  let minute = 0;
  const lines: string[] = [];
  const add = (line: object) => {
    const time = new Date(start + minute * 60_000).toISOString();
    const empty = { time, noteId: null, role: null, result: null };
    lines.push(JSON.stringify({ ...empty, event: 'heartbeat' }), JSON.stringify({ ...empty, ...line }));
    minute += 5;
  };
  add({ event: 'start', result: {} });
  // The log of a real run begins with its start.
  lines.shift();
  for (const { id, verdict, repo = 'o/project', path = `src/${id}.ts`, url = 'https://github.com/dep/buggy/issues/7', result } of notes) {
    const versions = { packageName: 'buggy', versions: { old: '1.0.0', current: '2.0.0' }, extraPackages: {}, currentFrom: { buggy: 'package.json' } };
    add({ noteId: id, event: 'note_start', result: { repo, path, url } });
    add({ noteId: id, role: 'historian', event: 'step_done', result: { commit: COMMIT, fixedAt: '2026-02-01T00:00:00Z', ...versions } });
    add({ noteId: id, role: 'prover', event: 'step_done', result: `runs/${name}/probes/${id}/probe.mjs` });
    const patch = verdict === 'healed' ? `runs/${name}/probes/${id}/removal.patch` : null;
    if (verdict !== undefined) add({ noteId: id, event: 'verdict', result: { verdict, reason: `why ${id}`, patch, remarks: null, gate: null, ...result } });
    else minute += 5;
  }
  if (stops) add({ event: 'stop', result: { reason: 'all notes done' } });
  writeFileSync(join(dir, 'night.jsonl'), lines.map((line) => `${line}\n`).join(''));

  const about = { time: '2026-12-23T09:00:00.000Z', commit: COMMIT };
  const reviews = notes.flatMap(({ id, against }): Review[] => {
    if (against === undefined) return [];
    return [{ ...about, noteId: id, result: against.length === 0 ? 'ready_to_propose' : 'needs_a_person', reasons: against, facts: null, answers: null }];
  });
  const tries = notes.flatMap(({ id, tried }): Try[] => (tried === undefined ? [] : [{ ...about, noteId: id, job: null, ours: null, report: null, ...tried }]));
  for (const [file, saved] of [['review.jsonl', reviews], ['tries.jsonl', tries]] as const) {
    if (saved.length > 0) writeFileSync(join(dir, file), saved.map((one) => `${JSON.stringify(one)}\n`).join(''));
  }
}

export function touch(root: string, ...paths: string[]): void {
  for (const path of paths) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), '');
  }
}
