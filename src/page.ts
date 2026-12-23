import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { HOUR, showDuration } from './clock.ts';
import { Html, html, link } from './html.ts';
import type { Piece } from './html.ts';
import { GROUPS, isReady, readPageData } from './page-data.ts';
import type { GroupKey, NightNote, PageData, PageNote } from './page-data.ts';
import { PageLinks, REPO_URL } from './page-links.ts';
import { count, currentPackage, describeObjection, describeTry, describeWhy, LAGOS_MS, oldPackage, shorten, showClock, showDay } from './page-text.ts';

export const PAGE_FILE = 'docs/index.html';

/** Writes the page about these runs. The first one is the night. Returns the numbers on it as plain text. */
export function savePage(root: string, names: readonly string[]): string[] {
  const data = readPageData(root, names);
  mkdirSync(join(root, 'docs'), { recursive: true });
  writeFileSync(join(root, PAGE_FILE), writePage(data, new PageLinks(root)));
  return describeNumbers(data);
}

interface Numbers {
  key: GroupKey;
  label: string;
  now: number;
  /** After the night. */
  before: number;
}

type Grouped = readonly { group: GroupKey }[];

/** The last two groups are rare, and only there when a note is in them. */
function countGroups({ notes, night }: { notes: Grouped; night: Grouped }): Numbers[] {
  const inGroup = (all: Grouped, key: GroupKey) => all.filter(({ group }) => group === key).length;
  return GROUPS.map(({ key, label }) => ({ key, label, now: inGroup(notes, key), before: inGroup(night, key) })).filter(
    ({ key, now, before }) => (key !== 'open' && key !== 'none') || now + before > 0,
  );
}

function countProjects(night: readonly NightNote[]): number {
  return new Set(night.map(({ story }) => story.repo)).size;
}

/** Notes of the night whose answer is another one now, also within `not proven`. */
function countChanged({ night, notes }: PageData): number {
  const before = new Map(night.map(({ story }) => [story.id, story.result?.verdict]));
  return notes.filter(({ story }) => before.has(story.id) && before.get(story.id) !== story.result?.verdict).length;
}

function describeNumbers(data: PageData): string[] {
  const { clock, night, notes } = data;
  const healed = notes.filter(({ group }) => group === 'healed');
  const ready = healed.filter(isReady).length;
  return [
    `the night: ${showDay(clock.to)}, ${showClock(clock.from)} to ${showClock(clock.to)} in Lagos, ${showDuration(clock.to - clock.from)}`,
    `notes of the night: ${night.length}, in ${count(countProjects(night), 'project', 'projects')}`,
    ...countGroups(data).map(({ label, now, before }) => `${label}: ${now} (${before} after the night)`),
    `all notes: ${notes.length}`,
    `answers that later runs changed: ${countChanged(data)}`,
    `look at these first: ${ready}`,
    `don't use this patch yet: ${healed.length - ready}`,
  ];
}

function writePage(data: PageData, links: PageLinks): string {
  const style = readOwn('page-style.css');
  const script = readOwn('page-filter.js');
  const policy = `default-src 'none'; style-src '${hashOf(style)}'; script-src '${hashOf(script)}'; base-uri 'none'; form-action 'none'`;
  const page = html`<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${policy}">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="no-referrer">
<title>Castoff: the morning of ${showDay(data.clock.to)}</title>
<style>${new Html(style)}</style>
</head>
<body>
${writeGreeting(data)}
<main>
${writeNight(data)}
${writeNumbers(data, links)}
${writeFirst(data.notes.filter(isReady), links)}
${writeNotYet(data.notes.filter((note) => note.group === 'healed' && !isReady(note)), links)}
${writeUpdates(data.notes.filter(({ group }) => group === 'update'), links)}
${writeWrong(data.notes, links)}
${writeRest(data.notes.filter(({ group }) => group !== 'healed' && group !== 'update'), links)}
</main>
${writeFooter(data, links)}
<script type="module">${new Html(script)}</script>
</body>
</html>
`;
  return page.text;
}

function readOwn(name: string): string {
  return readFileSync(new URL(name, import.meta.url), 'utf8');
}

function hashOf(text: string): string {
  return `sha256-${createHash('sha256').update(text).digest('base64')}`;
}

function writeGreeting({ clock, night }: PageData): Html {
  const { from, to, restarts, gaps } = clock;
  const breaks = [
    ...(restarts === 0 ? [] : [`it was started again ${count(restarts, 'time', 'times')}`]),
    ...(gaps.length === 0 ? [] : [`the Mac slept ${count(gaps.length, 'time', 'times')}`]),
  ];
  const alone = breaks.length === 0 ? 'Nobody touched it: its log has no restart and no gap.' : `It did not run in one go: ${breaks.join(', and ')}.`;
  return html`<header>
<p class="day">${showDay(to)}</p>
<h1>Good morning.</h1>
<p class="lead">The crew worked from ${showClock(from)} to ${showClock(to)}, Lagos time. That is ${showDuration(to - from)}. It looked at ${count(night.length, 'note', 'notes')} in ${count(countProjects(night), 'project', 'projects')}. ${alone}</p>
<p>A note is a comment in someone’s code that says: this can go once that bug is fixed.</p>
</header>`;
}

/** In percent of the strip. So the answer can also be read without colour. */
const HEIGHTS: Record<GroupKey, number> = { healed: 100, update: 86, broken: 66, unproven: 50, untestable: 36, other: 24, open: 24, none: 12 };
const labelOf = (key: GroupKey) => GROUPS.find((group) => group.key === key)!.label;

function writeNight({ night, clock }: PageData): Html {
  const width = 100 / Math.max(1, night.length);
  const bars = night.map(({ story, group, startedAt }, i) => {
    const place = html`x="${(i * width).toFixed(3)}%" y="${100 - HEIGHTS[group]}" width="${(width * 0.8).toFixed(3)}%" height="${HEIGHTS[group]}"`;
    return html`<rect class="${group}" ${place}><title>${showClock(startedAt)}, ${story.repo}: ${labelOf(group)}</title></rect>\n`;
  });
  const seen = countGroups({ night, notes: night }).filter(({ before }) => before > 0);
  const legend = seen.map(
    ({ key, label, before }) =>
      html`<li><svg class="swatch" width="10" height="20" aria-hidden="true"><rect class="${key}" y="${20 - HEIGHTS[key] / 5}" width="10" height="${HEIGHTS[key] / 5}"></rect></svg>${label}: ${before}</li>\n`,
  );
  return html`<section class="night" aria-labelledby="night">
<h2 id="night">The night, note by note</h2>
<p>Each bar is one note, in the order the crew took them. Colour and height show the answer it had at ${showClock(clock.to)}, when the crew stopped. The hours below are Lagos time.</p>
<svg class="strip" width="100%" height="126" aria-hidden="true">
${bars}${writeHours(night, clock.from)}</svg>
<ul class="legend">
${legend}</ul>
</section>`;
}

/** Every full hour, at the first note that started after it. Hours that would stand on top of each other are left out. */
function writeHours(night: readonly NightNote[], from: number): Html[] {
  const hours: Html[] = [];
  let lastPlace = -Infinity;
  let nextHour = Math.ceil((from + LAGOS_MS) / HOUR) * HOUR - LAGOS_MS;
  for (const [i, { startedAt }] of night.entries()) {
    if (startedAt < nextHour) continue;
    const hour = Math.floor((startedAt + LAGOS_MS) / HOUR) * HOUR - LAGOS_MS;
    nextHour = hour + HOUR;
    const place = (i * 100) / night.length;
    if (place - lastPlace < 6 || place < 3 || place > 97) continue;
    lastPlace = place;
    hours.push(html`<text x="${place.toFixed(3)}%" y="121" text-anchor="middle">${showClock(hour).slice(0, 2)}</text>\n`);
  }
  return hours;
}

const PLACES: Partial<Record<GroupKey, string>> = { healed: 'first', update: 'update', unproven: 'wrong' };

function writeNumbers(data: PageData, links: PageLinks): Html {
  const [, ...later] = data.runs;
  const numbers = countGroups(data).map(
    ({ key, label, now, before }) =>
      html`<li class="${key}"><a href="#${PLACES[key] ?? 'rest'}"><strong>${now}</strong> ${label}</a> <span>${before} after the night</span></li>\n`,
  );
  const names = later.map((name, i) => html`${i === 0 ? '' : ', '}${logLink(name, links)}`);
  const extra = data.notes.length - data.night.length;
  const changed = html`<p>These differ from the numbers above. Later rechecks tried more versions and changed ${count(countChanged(data), 'answer', 'answers')}${extra === 0 ? '' : ` and added ${count(extra, 'note', 'notes')}`}: ${names}.</p>`;
  return html`<section aria-labelledby="numbers">
<h2 id="numbers">Where the ${count(data.notes.length, 'note stands', 'notes stand')} now</h2>
${later.length === 0 ? null : changed}
<ul class="numbers">
${numbers}</ul>
</section>`;
}

function logLink(run: string, links: PageLinks): Piece {
  return link(links.ownFile(`runs/${run}/night.jsonl`), run) ?? run;
}

function writeFirst(notes: readonly PageNote[], links: PageLinks): Html {
  const cards = notes.map(
    (note) => html`<article>
<h3>${note.story.repo}</h3>
<p class="path">${showPath(note.story.path)}</p>
<p>The bug is in <b>${oldPackage(note)}</b>. It is gone in <b>${currentPackage(note)}</b>, which the project uses.</p>
<p>${describeTry(note.tried)}</p>
${links.list(note)}
</article>
`,
  );
  return html`<section aria-labelledby="first">
<h2 id="first">Look at these first <span class="count">${notes.length}</span></h2>
<p>The bug is gone, the review found nothing against the patch, and no check of the project failed because of it. The review is made by a model and can be wrong, so run the project’s own tests before you use one.</p>
${notes.length === 0 ? html`<p>None yet.</p>` : html`<div class="cards">\n${cards}</div>`}
</section>`;
}

interface Column {
  label: string;
  size: 'small' | 'medium' | 'large';
}

interface Row {
  group: GroupKey;
  cells: readonly Piece[];
}

const PLACE: Column = { label: 'Project and file', size: 'medium' };
const CHECK: Column = { label: 'Check it', size: 'medium' };

/** The first cell names the row. On a small screen each cell shows its own label. */
function writeTable(id: string, caption: string, columns: readonly Column[], rows: readonly Row[]): Html {
  if (rows.length === 0) return html`<p>None.</p>`;
  const head = columns.map(({ label, size }) => html`<th scope="col" class="${size}">${label}</th>`);
  const body = rows.map(({ group, cells: [first = null, ...rest] }) => {
    const others = rest.map((cell, i) => html`<td data-label="${columns[i + 1]!.label}">${cell}</td>`);
    return html`<tr data-answer="${group}"><th scope="row">${first}</th>${others}</tr>\n`;
  });
  return html`<table id="${id}">
<caption>${caption}</caption>
<thead><tr>${head}</tr></thead>
<tbody>
${body}</tbody>
</table>`;
}

function describePlace({ story: { repo, path } }: PageNote): Html {
  return html`${repo} <span class="path">${showPath(path)}</span>`;
}

/** A long path breaks after a slash where it can. */
function showPath(path: string): Html[] {
  return path.split('/').map((part, i) => (i === 0 ? html`${part}` : html`/<wbr>${part}`));
}

function writeNotYet(notes: readonly PageNote[], links: PageLinks): Html {
  const rows = notes.map((note) => ({ group: note.group, cells: [describePlace(note), currentPackage(note), describeObjection(note), links.list(note)] }));
  const columns: Column[] = [PLACE, { label: 'Package in use', size: 'small' }, { label: 'Why not yet', size: 'large' }, CHECK];
  return html`<section aria-labelledby="not-yet">
<h2 id="not-yet">Bug gone, but don’t use this patch yet <span class="count">${notes.length}</span></h2>
<p>The workaround has done its work here too. The patch is what needs a person.</p>
${writeTable('patches', 'Patches that need a person first', columns, rows)}
</section>`;
}

function writeUpdates(notes: readonly PageNote[], links: PageLinks): Html {
  const updateTo = ({ story }: PageNote) => [story.versions?.packageName, story.result!.updateTo].filter(Boolean).join(' ');
  const rows = notes.map((note) => ({ group: note.group, cells: [describePlace(note), currentPackage(note), updateTo(note), links.list(note)] }));
  const columns: Column[] = [PLACE, { label: 'In use, has the bug', size: 'medium' }, { label: 'Tested without the bug', size: 'medium' }, CHECK];
  return html`<section aria-labelledby="update">
<h2 id="update">Update first <span class="count">${notes.length}</span></h2>
<p>The version in use still has the bug, and a newer one does not. Once the package is updated, the workaround can go. The version named here is the lowest one we tested without the bug, so a lower one may do as well.</p>
${writeTable('packages', 'Packages to update first', columns, rows)}
</section>`;
}

function writeWrong(notes: readonly PageNote[], links: PageLinks): Html {
  const withVerdict = (verdict: string) => notes.filter(({ story }) => story.result?.verdict === verdict);
  const errors = withVerdict('error');
  const [unshown, unsure, flaky] = ['not_reproduced', 'could_not_tell', 'flaky'].map((verdict) => withVerdict(verdict).length) as [number, number, number];
  const says = ({ story }: PageNote) => story.result?.gate?.says ?? '';
  const isOpen = (note: PageNote) => note.story.result?.gate?.merged === false && note.story.result.gate.pull !== null;
  const refused = notes.filter((note) => isOpen(note) && says(note).startsWith('SonarQube failed it'));
  const unmerged = notes.filter((note) => (isOpen(note) && !refused.includes(note)) || says(note).startsWith('the pull request could not'));
  const list = (items: readonly PageNote[], why: (note: PageNote) => string) =>
    html`<ul class="plain">\n${items.map((note) => html`<li><p>${describePlace(note)}</p><p>${why(note)}</p>${links.list(note)}</li>\n`)}</ul>`;
  const audit = link(links.ownFile('AUDIT.md'), 'AUDIT.md');
  return html`<section aria-labelledby="wrong">
<h2 id="wrong">What went wrong</h2>
<h3>${count(errors.length, 'error', 'errors')}</h3>
${errors.length === 0 ? null : list(errors, ({ story }) => shorten(story.result!.reason))}
<h3>${count(refused.length, 'pull request', 'pull requests')} that SonarQube refused</h3>
${refused.length === 0 ? null : list(refused, (note) => shorten(says(note)))}
${unmerged.length === 0 ? null : html`<h3>${count(unmerged.length, 'other pull request', 'other pull requests')} not merged</h3>\n${list(unmerged, (note) => shorten(says(note)))}`}
<h3>${count(unshown + unsure + flaky, 'note', 'notes')} that could not be proven</h3>
<ul class="plain">
<li>${unshown}: the probe did not show the bug on any version we could compare with</li>
<li>${unsure}: our probe could not tell</li>
<li>${flaky}: the runs of our probe disagree</li>
</ul>
${audit === null ? null : html`<p>${audit} lists the mistakes we found when we checked the answers by hand.</p>`}
</section>`;
}

function writeRest(notes: readonly PageNote[], links: PageLinks): Html {
  const rows = notes.map((note) => ({ group: note.group, cells: [describePlace(note), labelOf(note.group), currentPackage(note), describeWhy(note), links.list(note)] }));
  const columns: Column[] = [PLACE, { label: 'Answer', size: 'small' }, { label: 'Package in use', size: 'small' }, { label: 'Why', size: 'medium' }, CHECK];
  return html`<section aria-labelledby="rest">
<h2 id="rest">Everything else <span class="count">${notes.length}</span></h2>
<p>These workarounds stay where they are.</p>
${notes.length === 0 ? null : writeFilter(notes)}
${writeTable('other-notes', 'The other notes', columns, rows)}
</section>`;
}

/** Hidden until the script shows it, because without the script it does nothing. */
function writeFilter(notes: readonly PageNote[]): Html {
  const there = GROUPS.filter(({ key }) => notes.some(({ group }) => group === key));
  return html`<div id="filter" class="filter" hidden>
<p><label for="search">Search</label> <input id="search" type="search" autocomplete="off"></p>
<p><label for="answer">Answer</label> <select id="answer"><option value="">all answers</option>${there.map(({ key, label }) => html`<option value="${key}">${label}</option>`)}</select></p>
<p><output id="shown" for="search answer"></output></p>
</div>`;
}

function writeFooter({ runs }: PageData, links: PageLinks): Html {
  const [night, ...later] = runs;
  const logs = [link(links.ownFile(`runs/${night}/night.jsonl`), 'the log of the night'), ...later.map((name) => link(links.ownFile(`runs/${name}/night.jsonl`), `the log of ${name}`))];
  const all = [link(REPO_URL, 'the repo'), ...logs].filter((one) => one !== null);
  return html`<footer>
<p>Nothing was sent to these projects. A person decides.</p>
<ul class="links">${all.map((one) => html`<li>${one}</li>`)}</ul>
</footer>`;
}
