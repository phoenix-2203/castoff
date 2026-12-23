import { readFileSync, realpathSync } from 'node:fs';
import { resolve, sep } from 'node:path';

/** A comment that ties a piece of code to a GitHub issue or pull request. */
export interface Note {
  /** Names the note in logs, saved state and the `probes/` folder. */
  id: string;
  /** `owner/name` of the project the note is in. */
  repo: string;
  /** The file that holds the note, from the root of the project. */
  path: string;
  /** The comment itself. */
  text: string;
  /** The issue or pull request the comment links to. */
  url: string;
  /** From the Scout. Higher is more likely to be testable. */
  rank?: number;
}

export interface IssueLink {
  repo: string;
  number: number;
}

const ID = /^[a-z0-9][a-z0-9-]{0,79}$/;
const REPO = /^[A-Za-z0-9][A-Za-z0-9-]*\/[A-Za-z0-9_.-]+$/;
const LINK = /^https:\/\/github\.com\/([^/]+\/[^/]+)\/(?:issues|pull)\/(\d+)$/;

export function isNoteId(text: string): boolean {
  return ID.test(text);
}

/** `owner/name`, as GitHub allows it. */
export function isRepoName(text: string): boolean {
  return REPO.test(text) && !/\/\.{1,2}$/.test(text);
}

/** Reads the notes file, only when it really is inside the project folder. A link that leads out does not count. */
export function readNotesFile(root: string, file: string): Note[] {
  const realRoot = realpathSync(root);
  const realFile = realpathSync(resolve(realRoot, file));
  if (!realFile.startsWith(realRoot + sep)) throw new Error(`the notes file must be inside the project folder: ${file}`);
  return parseNotes(readFileSync(realFile, 'utf8'));
}

/** Reads the text of a notes file: a JSON array of notes. Throws on anything that is not a clean note. */
export function parseNotes(json: string): Note[] {
  const value: unknown = JSON.parse(json);
  if (!Array.isArray(value)) throw new Error('the notes file must hold a JSON array');
  const notes = value.map((item, index) => parseNote(item, index));
  const ids = new Set<string>();
  for (const { id } of notes) {
    if (ids.has(id)) throw new Error(`two notes have the id ${id}`);
    ids.add(id);
  }
  return notes;
}

function parseNote(value: unknown, index: number): Note {
  const fields = (value ?? {}) as Record<string, unknown>;
  const field = (name: Exclude<keyof Note, 'rank'>, valid: (text: string) => boolean): string => {
    const text = fields[name];
    if (typeof text !== 'string' || !valid(text)) throw new Error(`note ${index + 1} has a bad ${name}`);
    return text;
  };
  const { rank } = fields;
  return {
    // The id and the path become file names, so neither may climb out of its folder.
    id: field('id', isNoteId),
    repo: field('repo', isRepoName),
    path: field('path', (text) => text.split('/').every((part) => part !== '' && part !== '.' && part !== '..')),
    text: field('text', (text) => text.trim() !== ''),
    url: field('url', (text) => LINK.test(text)),
    ...(typeof rank === 'number' ? { rank } : {}),
  };
}

export function parseLink(url: string): IssueLink {
  const match = LINK.exec(url);
  if (match === null || !REPO.test(match[1]!)) throw new Error(`not a GitHub issue or pull request: ${url}`);
  return { repo: match[1]!, number: Number(match[2]) };
}
