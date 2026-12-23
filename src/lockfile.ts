export interface LockQuery {
  /** Folder of the package.json that asks for the package, seen from the lockfile. `.` when they are together. */
  dir: string;
  packageName: string;
  /** What that package.json asks for. */
  wanted: string;
}

interface Reader {
  /** The version that one package.json gets. */
  one(text: string, query: LockQuery): string | undefined;
  /** Every version of a package in the whole file. */
  all(text: string, packageName: string): string[];
}

const READERS: Record<string, Reader> = {
  'pnpm-lock.yaml': { one: readPnpm, all: listPnpm },
  'yarn.lock': { one: readYarn, all: listYarn },
  'package-lock.json': { one: readNpm, all: listNpm },
  'npm-shrinkwrap.json': { one: readNpm, all: listNpm },
  'bun.lock': { one: readBun, all: listBun },
};

/** The lockfiles that can be read, in the order they are tried. */
export const LOCKFILES: readonly string[] = Object.keys(READERS);

const DEPENDENCY_SECTIONS = new Set(['dependencies', 'devDependencies', 'optionalDependencies']);

/** The version a lockfile holds for one package. Null when it cannot be read, or is not a version from npm. */
export function readLockedVersion(file: string, text: string, query: LockQuery): string | null {
  let version: string | undefined;
  try {
    version = READERS[file]?.one(text, query);
  } catch {
    return null;
  }
  return typeof version === 'string' && isVersion(version) ? version : null;
}

/** The different versions from npm that a lockfile holds of one package, whoever asked for them. */
export function listLockedVersions(file: string, text: string, packageName: string): string[] {
  try {
    return [...new Set(READERS[file]?.all(text, packageName).filter(isVersion))];
  } catch {
    return [];
  }
}

function isVersion(text: string): boolean {
  return /^\d+\.\d+\.\d+/.test(text);
}

/**
 * Reads only `key: value` lines and their indentation, which is all that pnpm uses for this part.
 * The file can hold two documents. The first one is then about pnpm itself.
 */
function readPnpm(text: string, { dir, packageName }: LockQuery): string | undefined {
  let parents: { indent: number; key: string }[] = [];
  for (const line of text.split('\n')) {
    const match = /^( *)(?:'([^']+)'|([^\s':][^:]*)):(?: (.*))?$/.exec(line);
    if (match === null) continue;
    const indent = match[1]!.length;
    parents = parents.filter((parent) => parent.indent < indent);
    parents.push({ indent, key: match[2] ?? match[3]! });
    if (match[4] === undefined) continue;

    // importers > folder > section > package > version. Old files leave out the first two or the last.
    const path = parents.map(({ key }) => key);
    if (path.at(-1) === 'version' && path.length > 2) path.pop();
    const folder = path[0] === 'importers' ? path.splice(0, 2)[1] : '.';
    if (folder === dir && path.length === 2 && DEPENDENCY_SECTIONS.has(path[0]!) && path[1] === packageName) {
      // The peers it was installed with come after the version, as in 11.14.0(react@19.3.1).
      return match[4].replaceAll("'", '').split(/[(_]/)[0];
    }
  }
  return undefined;
}

/** Its `packages` part has a line for each version, such as `jsdom@31.0.1:`, or `/jsdom/16.7.0_peers:` in old files. */
function listPnpm(text: string, packageName: string): string[] {
  // The last document is the one about the project.
  const lines = text.split(/^---$/m).at(-1)!.split('\n');
  const part = lines.slice(lines.indexOf('packages:') + 1);
  const end = part.findIndex((line) => /^\S/.test(line));
  return part.slice(0, end === -1 ? part.length : end).flatMap((line) => {
    if (!/^ {2}\S/.test(line)) return [];
    const key = line.trim().replaceAll("'", '').replace(/^\//, '').replace(/:$/, '');
    if (!key.startsWith(`${packageName}@`) && !key.startsWith(`${packageName}/`)) return [];
    return key.slice(packageName.length + 1).split(/[(_]/).slice(0, 1);
  });
}

function readYarn(text: string, { packageName, wanted }: LockQuery): string | undefined {
  const names = new Set([`${packageName}@${wanted}`, `${packageName}@npm:${wanted}`]);
  return yarnVersions(text, (entry) => names.has(entry))[0];
}

function listYarn(text: string, packageName: string): string[] {
  return yarnVersions(text, (entry) => {
    const range = entry.slice(entry.indexOf('@', 1) + 1).replace(/^npm:/, '');
    // An alias, as in alias@npm:jsdom@^31.0.0, holds the package it stands for.
    if (range.startsWith(`${packageName}@`)) return true;
    return entry.startsWith(`${packageName}@`) && !/[@:/]/.test(range);
  });
}

/** Both kinds of yarn.lock name each entry after everything that asked for it. */
function yarnVersions(text: string, matches: (entry: string) => boolean): string[] {
  const versions: string[] = [];
  let found = false;
  for (const line of text.split('\n')) {
    if (/^[^\s#]/.test(line)) {
      const askedBy = line.replaceAll('"', '').replace(/:$/, '').split(', ');
      found = askedBy.some(matches);
    } else if (found) {
      const version = /^ {2}version:? "?([^"\s]+)"?$/.exec(line);
      if (version !== null) versions.push(version[1]!);
    }
  }
  return versions;
}

interface NpmLock {
  packages?: Record<string, { version?: string; name?: string; link?: boolean }>;
  dependencies?: OldNpmPackages;
}

type OldNpmPackages = { [name: string]: { version?: string; dependencies?: OldNpmPackages } };

function readNpm(text: string, { dir, packageName }: LockQuery): string | undefined {
  const lock = JSON.parse(text) as NpmLock;
  if (lock.packages === undefined) return own(lock.dependencies, packageName)?.version;
  // As Node looks it up: in the folder's own node_modules, then in each one above it.
  const parts = dir === '.' ? [] : dir.split('/');
  for (let depth = parts.length; depth >= 0; depth--) {
    const entry = own(lock.packages, [...parts.slice(0, depth), 'node_modules', packageName].join('/'));
    if (entry === undefined) continue;
    // A link is a package of the project itself. Another name means an alias.
    const isOther = entry.link === true || (entry.name !== undefined && entry.name !== packageName);
    return isOther ? undefined : entry.version;
  }
  return undefined;
}

function listNpm(text: string, packageName: string): string[] {
  const lock = JSON.parse(text) as NpmLock;
  if (lock.packages === undefined) return listOldNpm(lock.dependencies ?? {}, packageName);
  const folder = 'node_modules/';
  return Object.entries(lock.packages).flatMap(([path, { version, name, link }]) => {
    // The rest are packages of the project itself.
    if (version === undefined || link === true || !path.includes(folder)) return [];
    const installed = name ?? path.slice(path.lastIndexOf(folder) + folder.length);
    return installed === packageName ? [version] : [];
  });
}

function listOldNpm(packages: OldNpmPackages, packageName: string): string[] {
  return Object.entries(packages).flatMap(([name, { version, dependencies = {} }]) => [
    ...(name === packageName && version !== undefined ? [version] : []),
    ...listOldNpm(dependencies, packageName),
  ]);
}

interface BunLock {
  workspaces: Record<string, { name?: string }>;
  packages: Record<string, [string, ...unknown[]]>;
}

/** It is JSON with a comma after the last item. */
function parseBun(text: string): BunLock {
  return JSON.parse(text.replace(/,(?=\s*[\]}])/g, '')) as BunLock;
}

function listBun(text: string, packageName: string): string[] {
  const resolved = Object.values(parseBun(text).packages).map(([name]) => name);
  return resolved.filter((name) => name.startsWith(`${packageName}@`)).map((name) => name.slice(packageName.length + 1));
}

function readBun(text: string, { dir, packageName }: LockQuery): string | undefined {
  const lock = parseBun(text);
  const workspace = own(lock.workspaces, dir === '.' ? '' : dir)?.name;
  const [resolved] = own(lock.packages, `${workspace}/${packageName}`) ?? own(lock.packages, packageName) ?? [];
  return resolved?.startsWith(`${packageName}@`) ? resolved.slice(packageName.length + 1) : undefined;
}

function own<T>(record: Record<string, T> | undefined, key: string): T | undefined {
  return record !== undefined && Object.hasOwn(record, key) ? record[key] : undefined;
}
