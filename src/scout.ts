import { existsSync, readFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { ghGraphql, ghSearchCode } from './github.ts';
import { readCurrentVersion, readPublishDates, readSource } from './historian.ts';
import type { Note } from './notes.ts';
import { saveFile } from './prover.ts';
import { findRemovalNotes, guessPackage, isOwnSource, noteId, rankNote } from './scout-rules.ts';
import { SCOUT_QUERIES } from './scout-queries.ts';
import type { ScoutQuery } from './scout-queries.ts';
import { pickVersions } from './versions.ts';
import { WaitError } from './waiting.ts';
import { work } from './work.ts';
import type { WorkOptions } from './work.ts';

export interface QueuedNote extends Note {
  /** Higher is more likely to be testable. */
  rank: number;
}

export interface ScoutOptions extends Pick<WorkOptions, 'log' | 'waitMs' | 'signal'> {
  /** Remembers which searches were done and what was seen, so that going on repeats nothing. */
  stateFile: string;
  queries?: readonly ScoutQuery[];
  /** Time between two searches. GitHub allows 10 a minute. */
  searchEveryMs?: number;
}

/** A file that a search found, and one link in it. */
interface Lead {
  repo: string;
  path: string;
  linkRepo: string;
  number: number;
}

interface State {
  /** How many of the queries are done. */
  done: number;
  /** Every lead that was looked at. */
  seen: string[];
  /** Text and link of every note taken, to find copies of a file in other repos. */
  texts: string[];
  perIssue: Record<string, number>;
}

interface LinkFacts {
  issue: { fixedAt: string; title: string } | null;
  repo: { stars: number } | null;
}

const SEARCH_EVERY_MS = 6_500;
const PER_GRAPHQL_CALL = 40;
const AT_ONCE = 4;
/** More notes about one bug would only repeat the same proof. */
const MAX_PER_ISSUE = 3;
const LINK = /https:\/\/github\.com\/([\w.-]+\/[\w.-]+)\/(?:issues|pull)\/(\d+)/g;

/** Finds real notes, one search at a time. */
export class Scout {
  readonly #options: ScoutOptions;
  readonly #queries: readonly ScoutQuery[];
  readonly #state: State;
  readonly #seen: Set<string>;
  readonly #texts: Set<string>;
  /** Publish dates by package, which many notes share. */
  readonly #dates = new Map<string, Promise<Record<string, string>>>();
  #lastSearch = 0;

  constructor(options: ScoutOptions) {
    this.#options = options;
    this.#queries = options.queries ?? SCOUT_QUERIES;
    this.#state = existsSync(options.stateFile)
      ? (JSON.parse(readFileSync(options.stateFile, 'utf8')) as State)
      : { done: 0, seen: [], texts: [], perIssue: {} };
    this.#seen = new Set(this.#state.seen);
    this.#texts = new Set(this.#state.texts);
  }

  /** Whether every search has been done. */
  get isDone(): boolean {
    return this.#state.done >= this.#queries.length;
  }

  /**
   * Does the next search and looks at everything it found. The notes are kept before the search counts as done, so
   * a kill in between only means that the same search is done again.
   */
  async next(keep: (notes: QueuedNote[]) => Promise<void>): Promise<void> {
    const query = this.#queries[this.#state.done]!;
    const { log, waitMs, signal } = this.#options;
    const checked = new Map<string, QueuedNote | string>();
    // Counted before it starts, so that a search that fails is not done again and again.
    this.#state.done++;
    const notes = await work({ log, waitMs, signal, about: { role: 'scout' } }, async () => {
      const leads = await this.#search(query);
      const facts = await lookUp(leads, signal);
      await inParallel(leads, AT_ONCE, async (lead) => {
        const key = keyOf(lead);
        // A retry after a wait goes on where it was.
        if (!checked.has(key)) checked.set(key, await this.#check(lead, facts));
      });
      return this.#take(query, leads, checked);
    });
    await keep(notes);
    await saveFile(this.#options.stateFile, JSON.stringify({ ...this.#state, seen: [...this.#seen], texts: [...this.#texts] }));
  }

  async #search({ terms, language }: ScoutQuery): Promise<Lead[]> {
    const { signal, searchEveryMs = SEARCH_EVERY_MS } = this.#options;
    const pause = this.#lastSearch + searchEveryMs - Date.now();
    if (pause > 0) await sleep(pause, undefined, signal === undefined ? {} : { signal });
    this.#lastSearch = Date.now();
    const hits = (await ghSearchCode(terms, language, signal)) ?? [];

    const leads = new Map<string, Lead>();
    for (const { path, repository, textMatches } of hits) {
      if (repository.isFork || !isOwnSource(path)) continue;
      for (const [, linkRepo, number] of textMatches.flatMap(({ fragment }) => [...fragment.matchAll(LINK)])) {
        const lead = { repo: repository.nameWithOwner, path, linkRepo: linkRepo!, number: Number(number) };
        if (linkRepo!.toLowerCase() !== lead.repo.toLowerCase() && !this.#seen.has(keyOf(lead))) leads.set(keyOf(lead), lead);
      }
    }
    return [...leads.values()];
  }

  /** The note, or in a few words why it is none. */
  async #check(lead: Lead, facts: Map<string, LinkFacts>): Promise<QueuedNote | string> {
    const { issue, repo } = facts.get(keyOf(lead))!;
    if (repo === null) return 'fork, archived or gone';
    if (issue === null) return 'bug not fixed';
    const { signal } = this.#options;
    const at = { repo: lead.repo, path: lead.path };
    try {
      const source = await readSource(at, signal);
      const comment = findRemovalNotes(source.text, lead.repo).find(
        (found) => found.number === lead.number && found.linkRepo === lead.linkRepo,
      );
      if (comment === undefined) return 'no comment that asks for removal';
      const packageName = guessPackage(source.manifests, lead.linkRepo);
      if (packageName === null) return 'package not in package.json';
      const current = await readCurrentVersion(lead.repo, source, packageName, signal);
      if ('problem' in current) return 'current version unknown';

      const dates = await this.#datesOf(packageName);
      const publishedAt = dates[pickVersions(dates, issue.fixedAt, current.version).current]!;
      const hasFix = Date.parse(publishedAt) > Date.parse(issue.fixedAt);
      const rank = rankNote({ words: `${comment.text} ${issue.title}`, packageName, hasFix, stars: repo.stars });
      return { id: noteId(lead.repo, lead.path, comment), ...at, text: comment.text, url: comment.url, rank };
    } catch (error) {
      if (error instanceof WaitError || signal?.aborted) throw error;
      return 'could not be read';
    }
  }

  #datesOf(packageName: string): Promise<Record<string, string>> {
    const known = this.#dates.get(packageName);
    if (known !== undefined) return known;
    const dates = readPublishDates(packageName, this.#options.signal);
    this.#dates.set(packageName, dates);
    // A failure is not kept, so that the next try asks again.
    dates.catch(() => this.#dates.delete(packageName));
    return dates;
  }

  #take(query: ScoutQuery, leads: readonly Lead[], checked: Map<string, QueuedNote | string>) {
    const notes: QueuedNote[] = [];
    const dropped: Record<string, number> = {};
    const drop = (why: string) => (dropped[why] = (dropped[why] ?? 0) + 1);
    for (const lead of leads) {
      const result = checked.get(keyOf(lead))!;
      this.#seen.add(keyOf(lead));
      if (typeof result === 'string') {
        drop(result);
        continue;
      }
      const text = `${result.text.toLowerCase().replace(/\s+/g, ' ')} ${lead.path.split('/').at(-1)}`;
      const count = this.#state.perIssue[result.url] ?? 0;
      if (this.#texts.has(text)) drop('copy of another note');
      else if (count >= MAX_PER_ISSUE) drop(`more than ${MAX_PER_ISSUE} notes about one bug`);
      else {
        this.#texts.add(text);
        this.#state.perIssue[result.url] = count + 1;
        notes.push(result);
      }
    }
    const summary = { search: `${query.terms.join(' ')} (${query.language})`, looked: leads.length, found: notes.length, dropped };
    return { output: notes, summary };
  }
}

function keyOf({ repo, path, linkRepo, number }: Lead): string {
  return `${repo} ${path} ${linkRepo}#${number}`;
}

/** Asks GitHub about the bugs and the repos of many leads in a few calls. */
async function lookUp(leads: readonly Lead[], signal: AbortSignal | undefined): Promise<Map<string, LinkFacts>> {
  const facts = new Map<string, LinkFacts>();
  for (let start = 0; start < leads.length; start += PER_GRAPHQL_CALL) {
    const some = leads.slice(start, start + PER_GRAPHQL_CALL);
    const named = (repo: string) => {
      const [owner, name] = repo.split('/');
      return `repository(owner: ${JSON.stringify(owner)}, name: ${JSON.stringify(name)})`;
    };
    const parts = some.flatMap(({ repo, linkRepo, number }, i) => [
      `issue${i}: ${named(linkRepo)} { found: issueOrPullRequest(number: ${number}) {
        ... on Issue { title state stateReason fixedAt: closedAt }
        ... on PullRequest { title state fixedAt: mergedAt }
      } }`,
      `repo${i}: ${named(repo)} { stargazerCount isFork isArchived }`,
    ]);
    const answers = await ghGraphql<RepoAnswer & IssueAnswer>(`{ ${parts.join('\n')} }`, signal);
    for (const [i, lead] of some.entries()) {
      facts.set(keyOf(lead), { issue: fixedIssue(answers[`issue${i}`]), repo: liveRepo(answers[`repo${i}`]) });
    }
  }
  return facts;
}

interface IssueAnswer {
  found?: { title: string; state: string; stateReason?: string | null; fixedAt: string | null } | null;
}

interface RepoAnswer {
  stargazerCount: number;
  isFork: boolean;
  isArchived: boolean;
}

/** Null unless it is an issue closed as completed, or a merged pull request. */
function fixedIssue(answer: IssueAnswer | null | undefined): LinkFacts['issue'] {
  const found = answer?.found;
  if (!found?.fixedAt || (found.state !== 'CLOSED' && found.state !== 'MERGED')) return null;
  if (found.stateReason === 'NOT_PLANNED' || found.stateReason === 'DUPLICATE') return null;
  return { fixedAt: found.fixedAt, title: found.title };
}

function liveRepo(answer: RepoAnswer | null | undefined): LinkFacts['repo'] {
  if (!answer || answer.isFork || answer.isArchived) return null;
  return { stars: answer.stargazerCount };
}

async function inParallel<T>(items: readonly T[], limit: number, action: (item: T) => Promise<void>): Promise<void> {
  const left = [...items];
  const worker = async () => {
    for (let item = left.shift(); item !== undefined; item = left.shift()) await action(item);
  };
  const results = await Promise.allSettled(Array.from({ length: limit }, worker));
  for (const result of results) if (result.status === 'rejected') throw result.reason;
}
