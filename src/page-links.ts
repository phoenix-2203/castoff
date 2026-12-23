import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { html, link } from './html.ts';
import type { Html } from './html.ts';
import { isNoteId, isRepoName } from './notes.ts';
import { OWN_REPO } from './own-repo.ts';
import type { PageNote } from './page-data.ts';

export const REPO_URL = `https://github.com/${OWN_REPO}`;
const COMMIT = /^[0-9a-f]{40}$/;

/** Where a reader can check what the page says. A file of ours is only linked when it is in this folder. */
export class PageLinks {
  readonly #root: string;

  constructor(root: string) {
    this.#root = root;
  }

  /** A file of our own repo, on GitHub. Null when it is not there. */
  ownFile(path: string): string | null {
    return existsSync(join(this.#root, path)) ? `${REPO_URL}/blob/main/${encodePath(path)}` : null;
  }

  /** Everything there is to check about a note. */
  list(note: PageNote): Html {
    const links = [
      link(note.story.url, 'bug'),
      link(projectFile(note), 'file'),
      link(this.#probe(note), 'probe'),
      link(this.#patch(note), 'patch'),
      link(pullOf(note), 'pull request'),
    ].filter((one) => one !== null);
    return links.length === 0 ? html`nothing to link` : html`<ul class="links">${links.map((one) => html`<li>${one}</li>`)}</ul>`;
  }

  /** The probe of a merged note is a file of its own. The others are together in the archive of their run. */
  #probe({ story: { id, result }, run, hasProbe }: PageNote): string | null {
    if (!hasProbe || !isNoteId(id)) return null;
    return this.ownFile(result?.gate?.merged === true ? `probes/${id}/probe.mjs` : `runs/${run}/probes.tar.gz`);
  }

  #patch({ story: { id, result }, run }: PageNote): string | null {
    const hasPatch = typeof result?.patch === 'string' && isNoteId(id);
    return hasPatch ? this.ownFile(`runs/${run}/probes/${id}/removal.patch`) : null;
  }
}

/** The file at the commit the note was read at. */
function projectFile({ story: { repo, path, commit } }: PageNote): string | null {
  const isPath = path.split('/').every((part) => !['', '.', '..'].includes(part));
  if (commit === null || !COMMIT.test(commit) || !isRepoName(repo) || !isPath) return null;
  return `https://github.com/${repo}/blob/${commit}/${encodePath(path)}`;
}

function pullOf({ story }: PageNote): string | null {
  const url = story.result?.gate?.url ?? null;
  return url?.startsWith(`${REPO_URL}/pull/`) === true ? url : null;
}

function encodePath(path: string): string {
  return path.split('/').map(encodeURIComponent).join('/');
}
