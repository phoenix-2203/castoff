export interface VersionPick {
  old: string;
  current: string;
}

type Parts = readonly [major: number, minor: number, patch: number];

/**
 * Picks the two versions to probe. Pre-releases are ignored. Throws when either cannot be picked.
 *
 * @param publishedAt npm's `time` field: version to ISO date. Its `created` and `modified` keys are ignored.
 * @param fixedAt ISO date of the fix.
 * @param wanted What the project's package.json asks for: an exact version, `^x.y.z` or `~x.y.z`.
 */
export function pickVersions(
  publishedAt: Readonly<Record<string, string>>,
  fixedAt: string,
  wanted: string,
): VersionPick {
  const stable = Object.entries(publishedAt).flatMap(([version, date]) => {
    const parts = parseStable(version);
    return parts === null ? [] : [{ version, parts, time: parseDate(date) }];
  });

  const fixTime = parseDate(fixedAt);
  // The highest, not the newest: an older major line can get a patch after the latest release.
  const old = stable.filter(({ time }) => time < fixTime).sort((a, b) => compare(b.parts, a.parts))[0];
  if (old === undefined) throw new Error(`no stable release was published before the fix on ${fixedAt}`);

  const accepts = parseWanted(wanted);
  const current = stable.filter(({ parts }) => accepts(parts)).sort((a, b) => compare(b.parts, a.parts))[0];
  if (current === undefined) throw new Error(`no stable release matches ${wanted}`);

  return { old: old.version, current: current.version };
}

function parseStable(version: string): Parts | null {
  const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(version);
  return match === null ? null : [Number(match[1]), Number(match[2]), Number(match[3])];
}

function parseDate(date: string): number {
  const time = Date.parse(date);
  if (Number.isNaN(time)) throw new Error(`not a date: ${date}`);
  return time;
}

function parseWanted(wanted: string): (parts: Parts) => boolean {
  const operator = /^[\^~]/.exec(wanted)?.[0] ?? '';
  const base = parseStable(wanted.slice(operator.length));
  if (base === null) throw new Error(`cannot read the wanted version: ${wanted}`);

  // How many leading numbers must stay the same.
  let fixed = 3;
  if (operator === '~') fixed = 2;
  // ^ keeps everything up to the first number that is not zero.
  if (operator === '^') fixed = base[0] > 0 ? 1 : base[1] > 0 ? 2 : 3;

  return (parts) => compare(parts, base) >= 0 && base.slice(0, fixed).every((number, i) => number === parts[i]);
}

function compare(a: Parts, b: Parts): number {
  return a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
}
