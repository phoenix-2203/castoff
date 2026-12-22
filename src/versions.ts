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
 * @param current The exact version the project uses, never a range.
 */
export function pickVersions(
  publishedAt: Readonly<Record<string, string>>,
  fixedAt: string,
  current: string,
): VersionPick {
  const stable = Object.entries(publishedAt).flatMap(([version, date]) => {
    const parts = parseStable(version);
    return parts === null ? [] : [{ version, parts, time: parseDate(date) }];
  });

  const fixTime = parseDate(fixedAt);
  // The highest, not the newest: an older major line can get a patch after the latest release.
  const old = stable.filter(({ time }) => time < fixTime).sort((a, b) => compare(b.parts, a.parts))[0];
  if (old === undefined) throw new Error(`no stable release was published before the fix on ${fixedAt}`);

  if (!isExactStable(current)) throw new Error(`not an exact stable version: ${current}`);
  if (!stable.some(({ version }) => version === current)) throw new Error(`${current} is not on npm`);

  return { old: old.version, current };
}

export function isExactStable(version: string): boolean {
  return parseStable(version) !== null;
}

/** The highest version that is not a pre-release. */
export function highestStable(versions: readonly string[]): string | undefined {
  return versions.filter(isExactStable).sort((a, b) => compare(parseStable(b)!, parseStable(a)!))[0];
}

/** Whether npm would read this as a range of versions, not as a tag, a link or another package. */
export function isRange(wanted: string): boolean {
  const parts = wanted.split(/[\s|]+/).filter((part) => part !== '');
  return parts.every((part) => /^(?:[\^~<>=]*v?[\dxX*][\d.xX*]*(?:-[0-9A-Za-z.-]+)?|[<>=~^]+|-)$/.test(part));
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

function compare(a: Parts, b: Parts): number {
  return a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
}
