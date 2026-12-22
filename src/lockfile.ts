export interface LockQuery {
  /** Folder of the package.json that asks for the package, seen from the lockfile. `.` when they are together. */
  dir: string;
  packageName: string;
  /** What that package.json asks for. */
  wanted: string;
}

type Reader = (text: string, query: LockQuery) => string | undefined;

const READERS: Record<string, Reader> = {
  'pnpm-lock.yaml': readPnpm,
  'yarn.lock': readYarn,
  'package-lock.json': readNpm,
  'npm-shrinkwrap.json': readNpm,
  'bun.lock': readBun,
};

/** The lockfiles that can be read, in the order they are tried. */
export const LOCKFILES: readonly string[] = Object.keys(READERS);

const DEPENDENCY_SECTIONS = new Set(['dependencies', 'devDependencies', 'optionalDependencies']);

/** The version a lockfile holds for one package. Null when it cannot be read, or is not a version from npm. */
export function readLockedVersion(file: string, text: string, query: LockQuery): string | null {
  let version: string | undefined;
  try {
    version = READERS[file]?.(text, query);
  } catch {
    return null;
  }
  return typeof version === 'string' && /^\d+\.\d+\.\d+/.test(version) ? version : null;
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

/** Both kinds of yarn.lock name each entry after everything that asked for it. */
function readYarn(text: string, { packageName, wanted }: LockQuery): string | undefined {
  const names = new Set([`${packageName}@${wanted}`, `${packageName}@npm:${wanted}`]);
  let found = false;
  for (const line of text.split('\n')) {
    if (/^[^\s#]/.test(line)) {
      const askedBy = line.replaceAll('"', '').replace(/:$/, '').split(', ');
      found = askedBy.some((name) => names.has(name));
    } else if (found) {
      const version = /^ {2}version:? "?([^"\s]+)"?$/.exec(line);
      if (version !== null) return version[1];
    }
  }
  return undefined;
}

interface NpmLock {
  packages?: Record<string, { version?: string; name?: string; link?: boolean }>;
  dependencies?: Record<string, { version?: string }>;
}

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

interface BunLock {
  workspaces: Record<string, { name?: string }>;
  packages: Record<string, [string, ...unknown[]]>;
}

function readBun(text: string, { dir, packageName }: LockQuery): string | undefined {
  // It is JSON with a comma after the last item.
  const lock = JSON.parse(text.replace(/,(?=\s*[\]}])/g, '')) as BunLock;
  const workspace = own(lock.workspaces, dir === '.' ? '' : dir)?.name;
  const [resolved] = own(lock.packages, `${workspace}/${packageName}`) ?? own(lock.packages, packageName) ?? [];
  return resolved?.startsWith(`${packageName}@`) ? resolved.slice(packageName.length + 1) : undefined;
}

function own<T>(record: Record<string, T> | undefined, key: string): T | undefined {
  return record !== undefined && Object.hasOwn(record, key) ? record[key] : undefined;
}
