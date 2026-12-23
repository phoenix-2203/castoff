import { contentsPath } from './historian.ts';
import { gh, ghJson } from './github.ts';
import { OWN_REPO } from './own-repo.ts';

export interface Proposal {
  branch: string;
  /** Path in our repo to content. */
  files: Record<string, string>;
  title: string;
  body: string;
}

export interface Publication {
  pull: number;
  url: string;
  /** The commit SonarQube must pass, and the only one that may be merged. */
  commit: string;
}

const REPO = `repos/${OWN_REPO}`;
const OWNER = OWN_REPO.split('/')[0]!;

/**
 * Puts the files on a branch of our own repo and opens a pull request. Each action first checks whether it was
 * already done, so running this again after a kill finishes the rest. Null when main already has these files.
 */
export async function publish(proposal: Proposal, signal?: AbortSignal): Promise<Publication | null> {
  const commit = await publishFiles(proposal, signal);
  if (commit === null) return null;
  const { branch, title, body } = proposal;
  const query = new URLSearchParams({ head: `${OWNER}:${branch}`, state: 'all' });
  const [existing] = await ghJson<{ number: number; html_url: string }[]>(`${REPO}/pulls?${query}`, { signal });
  const pull =
    existing ??
    (await ghJson<{ number: number; html_url: string }>(`${REPO}/pulls`, {
      signal,
      body: { title, body, head: branch, base: 'main' },
    }));
  return { pull: pull.number, url: pull.html_url, commit };
}

async function publishFiles({ branch, files, title }: Proposal, signal: AbortSignal | undefined): Promise<string | null> {
  const main = await readRef('main', signal);
  const head = await readRef(branch, signal);
  if (await hasFiles(head ?? main!, files, signal)) return head;

  await checkMayPush(signal);
  const parent = head ?? main!;
  const { tree } = await ghJson<{ tree: { sha: string } }>(`${REPO}/git/commits/${parent}`, { signal });
  const entries = Object.entries(files).map(([path, content]) => ({ path, mode: '100644', type: 'blob', content }));
  const { sha: newTree } = await ghJson<{ sha: string }>(`${REPO}/git/trees`, {
    signal,
    body: { base_tree: tree.sha, tree: entries },
  });
  const { sha } = await ghJson<{ sha: string }>(`${REPO}/git/commits`, {
    signal,
    body: { message: title, tree: newTree, parents: [parent] },
  });
  // Until here nothing points at the new commit, so a kill leaves nothing behind.
  if (head === null) await gh(`${REPO}/git/refs`, { signal, body: { ref: `refs/heads/${branch}`, sha } });
  else await gh(`${REPO}/git/refs/heads/${branch}`, { signal, method: 'PATCH', body: { sha, force: false } });
  return sha;
}

/**
 * Anyone can run the crew with a login of their own. GitHub can answer a write without the right to it with a bare 404,
 * so this asks first and says what is wrong. When GitHub does not say, the write itself decides.
 */
async function checkMayPush(signal: AbortSignal | undefined): Promise<void> {
  const { permissions } = await ghJson<{ permissions?: { push?: boolean } }>(REPO, { signal });
  if (permissions?.push === false) throw new Error(`the login that gh uses has no right to push to ${OWN_REPO}`);
}

/** The newest commit of a branch of our own repo. Null when there is no such branch. */
export async function readRef(branch: string, signal: AbortSignal | undefined): Promise<string | null> {
  const ref = await ghJson<{ object: { sha: string } }>(`${REPO}/git/ref/heads/${branch}`, { signal, optional: true });
  return ref?.object.sha ?? null;
}

/** Whether our own repo has exactly these files at a commit. */
export async function hasFiles(commit: string, files: Record<string, string>, signal: AbortSignal | undefined): Promise<boolean> {
  for (const [path, content] of Object.entries(files)) {
    const saved = await gh(contentsPath(OWN_REPO, path, commit), { signal, raw: true, optional: true });
    if (saved !== content) return false;
  }
  return true;
}

/** Merges the pull request at exactly the commit that passed. GitHub refuses when the branch has moved on. */
export async function merge({ pull, commit }: Publication, signal?: AbortSignal): Promise<void> {
  const { merged, head } = await ghJson<{ merged: boolean; head: { sha: string } }>(`${REPO}/pulls/${pull}`, { signal });
  if (head.sha !== commit) throw new Error(`pull request ${pull} is at ${head.sha}, not at ${commit} which passed`);
  if (merged) return;
  await gh(`${REPO}/pulls/${pull}/merge`, { signal, method: 'PUT', body: { sha: commit, merge_method: 'merge' } });
}

/** Text from elsewhere, so that GitHub shows it as it is. A live link would leave a mention on someone else's issue. */
export function asPlainText(text: string): string {
  return `\`\`\`\`text\n${text.replaceAll('````', "'''")}\n\`\`\`\``;
}
