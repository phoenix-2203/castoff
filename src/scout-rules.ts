import { createHash } from 'node:crypto';
import { basename, extname } from 'node:path';
import type { Manifest } from './historian.ts';

/** What makes a comment a real note, and which files are worth reading. No network here. */

/** Matches any of the words, where each may be a small pattern of its own. */
const anyWord = (...words: string[]) => new RegExp(String.raw`\b(?:${words.join('|')})\b`, 'i');

const LINK = /https:\/\/github\.com\/([\w.-]+\/[\w.-]+)\/(?:issues|pull)\/(\d+)/g;
const REMOVE = anyWord(
  ...['removed?', 'removing', 'deleted?', 'drop', 'dropped', 'revert', 'undo', 'un-?skip', 're-?enable', 'uncomment'],
  ...['switch back', 'go back', 'not needed', 'no longer needed', 'unnecessary'],
);
const CONDITION = anyWord('once', 'when', 'after', 'until', 'till', 'as soon as', 'if', 'now that');
const TEMPORARY = anyWord(
  ...['work-?arounds?', 'works? around', 'working around', 'hacks?', 'hacky', 'temporary', 'temporarily'],
  ...['skip', 'skipped', 'skipping', 'disabled? until', 'blocked by', 'waiting for'],
);

/** Bugs that a small Node script can rarely show. */
const HARD_WORDS = anyWord(
  ...['safari', 'firefox', 'chrome', 'chromium', 'webkit', 'ios', 'android', 'iphone', 'windows', 'browser'],
  ...['css', 'layout', 'scroll', 'animation', 'hmr', 'hot reload'],
);
const HARD_PACKAGES = ['next', 'nuxt', 'electron', 'expo', 'react-native', '@storybook/', 'storybook', 'playwright', '@playwright/', 'puppeteer', 'cypress', 'gatsby'];

const SOURCE_FILE = /\.[cm]?[jt]sx?$/i;
const BUILT_FILE = /[.-](?:min|bundle|generated|d)\.[cm]?[jt]s$/i;
const OTHER_FOLDERS = new Set([
  ...['node_modules', 'bower_components', 'vendor', 'vendors', 'vendored', 'third_party', 'third-party', 'thirdparty', 'external'],
  ...['dist', 'build', 'out', 'es', 'cjs', 'umd', 'esm', 'bundle', 'bundles', '.yarn', '.next', 'public', 'static', 'assets'],
  ...['generated', '__generated__', '__snapshots__'],
]);

/** JavaScript or TypeScript source that people of this project wrote. */
export function isOwnSource(path: string): boolean {
  if (!SOURCE_FILE.test(path) || BUILT_FILE.test(path)) return false;
  return !path.toLowerCase().split('/').slice(0, -1).some((folder) => OTHER_FOLDERS.has(folder));
}

export interface Comment {
  text: string;
  url: string;
  /** `owner/name` that the link goes to. */
  linkRepo: string;
  number: number;
}

/** The comments that name a bug elsewhere and say that the code next to them can go. */
export function findRemovalNotes(text: string, noteRepo: string): Comment[] {
  const found = new Map<string, Comment>();
  for (const comment of commentsOf(text)) {
    if (!TEMPORARY.test(comment) && !(REMOVE.test(comment) && CONDITION.test(comment))) continue;
    for (const [url, linkRepo, number] of comment.matchAll(LINK)) {
      // A link to the project's own issue is about the project, not about a package it uses.
      if (linkRepo!.toLowerCase() === noteRepo.toLowerCase() || found.has(url)) continue;
      found.set(url, { text: comment, url, linkRepo: linkRepo!, number: Number(number) });
    }
  }
  return [...found.values()];
}

/** Blocks of comment lines that follow each other, and comments at the end of a line of code. */
function commentsOf(text: string): string[] {
  const comments: string[] = [];
  let block: string[] = [];
  for (const line of [...text.split('\n'), '']) {
    const trimmed = line.trim();
    if (/^(?:\/\/|\*|\{?\/\*)/.test(trimmed)) {
      block.push(withoutEnd(trimmed.replace(/^[{/*]+/, '')));
      continue;
    }
    comments.push(block.join('\n').trim());
    block = [];
    // The space keeps the // of a link in code from looking like a comment.
    const end = line.search(/\s\/[/*]/);
    if (end !== -1) comments.push(withoutEnd(line.slice(end + 3)));
  }
  return comments.filter((comment) => comment !== '');
}

/** Takes the end of a block comment off. In JSX a brace follows it. */
function withoutEnd(comment: string): string {
  return comment.trim().replace(/\*\/\}?$/, '').trim();
}

/** The npm package of a GitHub repo that the project asks for. Null when none of them clearly is. */
export function guessPackage(manifests: readonly Manifest[], linkRepo: string): string | null {
  const [owner, repo] = linkRepo.toLowerCase().split('/') as [string, string];
  const plain = repo.replace(/[.-]?js$/, '');
  const asked = manifests.flatMap(({ wanted }) => Object.keys(wanted));
  const tests: ((name: string) => boolean)[] = [
    (name) => name === repo || name === plain,
    (name) => name === `@${owner}/${repo}` || name === `@${owner}/${plain}`,
    (name) => name === `@${repo}/core` || name === `@${plain}/core`,
    (name) => name.startsWith(`@${repo}/`) || name.startsWith(`@${plain}/`),
  ];
  for (const matches of tests) {
    const name = asked.find(matches);
    if (name !== undefined) return name;
  }
  return null;
}

export interface Prospect {
  /** What the comment and the issue title say. */
  words: string;
  packageName: string;
  /** Whether the project already uses a version published after the fix. */
  hasFix: boolean;
  stars: number;
}

/** Higher is more likely to be testable, and to be proven. */
export function rankNote({ words, packageName, hasFix, stars }: Prospect): number {
  let rank = Math.min(3, Math.floor(Math.log10(stars + 1)));
  // Without the fix in the version it uses, a project cannot drop the workaround yet.
  if (hasFix) rank += 10;
  if (HARD_WORDS.test(words)) rank -= 5;
  if (HARD_PACKAGES.some((name) => packageName.startsWith(name))) rank -= 4;
  return rank;
}

/** A name that is the same each time for the same note, and safe as a folder and branch name. */
export function noteId(repo: string, path: string, { url, linkRepo, number }: Pick<Comment, 'url' | 'linkRepo' | 'number'>): string {
  const words = (text: string) => text.toLowerCase().slice(0, 20).split(/[^a-z0-9]+/);
  const hash = createHash('sha256').update(`${repo}\n${path}\n${url}`).digest('hex').slice(0, 6);
  const names = [basename(repo), basename(path, extname(path)), basename(linkRepo)];
  return [...names.flatMap(words), number, hash].filter((part) => part !== '').join('-');
}
