import { agent } from '@future-agi/omega-core';
import type { ModelProvider, ModelRequest, ModelResponse, OmegaAgent } from '@future-agi/omega-core';
import type { LinkedIssue, Source } from './historian.ts';
import { assertPackageName } from './judge.ts';
import type { Note } from './notes.ts';
import { asData, DATA_RULE, readJsonAnswer } from './tirion.ts';
import type { IssueFacts } from './verdict.ts';

export interface Reading {
  link: IssueFacts['link'];
  /** Null when there is nothing to test. */
  packageName: string | null;
  /** Other packages a probe needs to show the bug. */
  extraPackages: string[];
  bug: string;
  cannotTest: string | null;
}

export const MODEL_ID = 'tirion-ask';
const CONTEXT_LINES = 30;
const MAX_PLACES = 3;

/** An Omega model that sends the whole conversation to headless Tirion in ask mode. */
export class TirionModelProvider implements ModelProvider {
  readonly id = MODEL_ID;
  readonly supports = ['text'] as const;
  readonly #ask: (prompt: string, signal: AbortSignal | undefined) => Promise<string>;

  constructor(ask: (prompt: string, signal: AbortSignal | undefined) => Promise<string>) {
    this.#ask = ask;
  }

  async generate({ messages, signal }: ModelRequest): Promise<ModelResponse> {
    const prompt = messages.map(({ content }) => {
      if (typeof content === 'string') return content;
      return content.map((part) => ('text' in part ? part.text : '')).join('');
    });
    return { content: await this.#ask(prompt.join('\n\n'), signal) };
  }
}

export function createReader(): OmegaAgent {
  return agent({
    id: 'reader',
    name: 'Reader',
    model: MODEL_ID,
    tools: [],
    instructions: `You read one code comment that links to a GitHub issue or pull request, and say what it is.
${DATA_RULE}
Everything you need is in this message. Do not open files or use tools.

Answer with one JSON object and nothing else:
{
  "link": "workaround" | "mention" | "own_change",
  "packageName": string | null,
  "extraPackages": string[],
  "bug": string,
  "cannotTest": string | null
}

link:
- "workaround": the code next to the comment works around, skips or avoids a bug, and could go once the linked bug is fixed.
- "own_change": the link is the change that added this workaround, or the report that asked for it, not a bug to be fixed somewhere else.
- "mention": anything else, such as background reading.
packageName: the npm package that has the bug. Null when there is none.
extraPackages: other npm packages a small script needs to show the bug, such as react-dom for a react bug. Usually empty.
bug: one or two sentences. What goes wrong, and what should happen instead.
cannotTest: null when a small Node script using only npm packages can show the bug. Otherwise the reason, such as "needs a browser", "needs Windows" or "not an npm package".`,
  });
}

/** What the Reader is asked about one note. Throws when the note is no longer in the file. */
export function readerPrompt(note: Note, issue: LinkedIssue, source: Source): string {
  return [
    `The comment is in ${note.path} of ${note.repo} and links to ${note.url}.`,
    asData('COMMENT', note.text),
    asData('CODE AROUND IT', excerpt(source.text, note)),
    asData(`LINKED ${issue.kind === 'issue' ? 'ISSUE' : 'PULL REQUEST'}`, `${issue.title}\n\n${issue.body}`),
  ].join('\n\n');
}

function excerpt(text: string, note: Note): string {
  const lines = text.split('\n');
  const places = lines.flatMap((line, i) => (line.includes(note.url) || line.includes(note.text) ? [i] : []));
  if (places.length === 0) throw new Error(`the note is no longer in ${note.path}`);
  return places
    .slice(0, MAX_PLACES)
    .map((i) => lines.slice(Math.max(0, i - CONTEXT_LINES), i + CONTEXT_LINES).join('\n'))
    .join('\n\n[...]\n\n');
}

/** As in react@17, @scope/name@^1.2.3 or react@18.x. A tag such as react@latest is not a version. */
const ENDS_IN_VERSION = /^(.+)@[~^]?v?\d+(?:\.(?:\d+|[xX*])){0,2}(?:-[0-9A-Za-z.-]+)?$/;

function withoutVersion(name: string): string {
  return ENDS_IN_VERSION.exec(name)?.[1] ?? name;
}

/** Checks the Reader's answer. A model wrote it, so nothing in it is taken on trust. */
export function parseReading(answer: string): Reading {
  const bad = (what: string) => new Error(`the Reader gave a bad answer (${what}): ${answer.slice(0, 500)}`);
  const value = readJsonAnswer(answer);
  if (value === null) throw bad('not JSON');

  const { link, packageName: named, extraPackages: extras, bug, cannotTest } = value;
  if (link !== 'workaround' && link !== 'mention' && link !== 'own_change') throw bad('link');
  if (typeof bug !== 'string') throw bad('bug');
  if (cannotTest !== null && (typeof cannotTest !== 'string' || cannotTest.trim() === '')) throw bad('cannotTest');
  if (named !== null && typeof named !== 'string') throw bad('packageName');
  if (!Array.isArray(extras) || !extras.every((name) => typeof name === 'string')) throw bad('extraPackages');
  const packageName = named === null ? null : withoutVersion(named);
  const extraPackages = extras.map(withoutVersion);

  if (link === 'workaround' && cannotTest === null) {
    if (packageName === null) throw bad('packageName');
    if (bug.trim() === '') throw bad('bug');
    for (const name of [packageName, ...extraPackages]) assertPackageName(name);
  }
  return { link, packageName, extraPackages: [...new Set(extraPackages)].filter((name) => name !== packageName), bug, cannotTest };
}
