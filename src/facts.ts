import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join, relative } from 'node:path';
import { compare } from 'semver';
import { gitEnv } from './clone.ts';
import type { Project } from './clone.ts';
import { findTakenOut, isCodeFile, isSameCode, readCode } from './code.ts';
import type { Code, TakenOut } from './code.ts';
import { foldersUpFrom, readPublishDates, readVersionsInRange } from './historian.ts';
import { LOCKFILES } from './lockfile.ts';
import { run } from './process.ts';
import { isRange } from './versions.ts';
import { WaitError } from './waiting.ts';
import { errorText } from './work.ts';

/** A line in a file of the project. Lines count from 1. */
export interface Place {
  file: string;
  line: number;
}

export interface Use extends Place {
  /** This file imports the changed file by a relative path, so it surely means the same thing. */
  importsIt: boolean;
}

export interface StillUsed extends TakenOut {
  /** Other files with the same name in their code, the ones that import the changed file first. */
  uses: Use[];
  /** Uses beyond those. */
  more: number;
}

/** What one package.json says about the package. */
export interface Supported extends Place {
  section: string;
  range: string;
  /** Whether it allows a version from before the fix. Null when that could not be worked out. */
  allowsOld: boolean | null;
  /** The lowest and the highest version from before the fix that it allows, or why it is not known. */
  because: string;
}

export interface Facts {
  /** The commit they are about. */
  commit: string;
  /** Why the patch does not apply. Null when it does. */
  patchProblem: string | null;
  /** False when only comments change. Null when it could not be worked out. */
  changesCode: boolean | null;
  takenOut: StillUsed[];
  /** Where the code names the package. */
  packageUses: Place[];
  /** Uses of the package beyond those. */
  morePackageUses: number;
  supported: Supported[];
  /** Files that are too large to search. */
  notSearched: string[];
}

export interface FactsRequest {
  project: Project;
  /** The changed file. */
  path: string;
  patch: string;
  packageName: string | null;
  /** When the bug was fixed, as an ISO time. */
  fixedAt: string | null;
  /** A folder of the caller, outside the project. */
  temp: string;
}

const MAX_USES = 15;
const MAX_PACKAGE_USES = 30;
const MAX_FILE_CHARS = 1_000_000;
/** Other files that can hold code or settings. In these a name is searched for as a word. */
const OTHER_FILES = /\.(?:vue|svelte|astro|mdx|html|json)$/;
const SECTIONS = ['dependencies', 'peerDependencies', 'optionalDependencies', 'devDependencies', 'engines'];

/** Everything about a patch that plain code can find out. No model takes part. */
export async function findFacts(request: FactsRequest, signal?: AbortSignal): Promise<Facts> {
  const { project, path, patch } = request;
  const before = await project.read(path);
  const patched = before === null ? { problem: `${path} is not in the project` } : await applyPatch(before, path, patch, request.temp, signal);
  const [code, newCode] = 'text' in patched ? [readCode(path, before!), readCode(path, patched.text)] : [null, null];
  const canCompare = code !== null && newCode !== null;
  const search = await searchProject(request, canCompare ? findTakenOut(code, newCode) : []);
  return {
    commit: project.commit,
    patchProblem: 'problem' in patched ? patched.problem : null,
    changesCode: canCompare ? !isSameCode(code, newCode) : null,
    ...search,
    supported: await findSupported(request, signal),
  };
}

/** Applies the patch to a copy of the one file, so that the clone stays as it is. */
async function applyPatch(
  before: string,
  path: string,
  patch: string,
  temp: string,
  signal: AbortSignal | undefined,
): Promise<{ text: string } | { problem: string }> {
  const dir = join(temp, 'patched');
  await rm(dir, { recursive: true, force: true });
  await mkdir(join(dir, dirname(path)), { recursive: true });
  await writeFile(join(dir, path), before);
  const options = { cwd: dir, env: gitEnv(temp), timeoutMs: 60_000, stdin: patch, signal };
  const result = await run('git', ['apply', '--whitespace=nowarn', '-'], options);
  if (result.exitCode !== 0) return { problem: result.stderr.trim() || `git apply exited ${result.exitCode}` };
  return { text: await readFile(join(dir, path), 'utf8') };
}

interface FoundInFile {
  /** Name to the lines that have it. */
  names: Map<string, number[]>;
  packageLines: number[];
  /** Lines that import the changed file. */
  importLines: number[];
}

interface Wanted {
  path: string;
  names: ReadonlySet<string>;
  packageName: string | null;
}

/** Goes through every file of the project once. */
async function searchProject(
  { project, path, packageName }: FactsRequest,
  takenOut: readonly TakenOut[],
): Promise<Pick<Facts, 'takenOut' | 'packageUses' | 'morePackageUses' | 'notSearched'>> {
  const wanted = { path, names: new Set(takenOut.map(({ name }) => name)), packageName };
  const found = new Map<string, FoundInFile>();
  const notSearched: string[] = [];
  for (const file of [...project.files].filter(canSearch).sort(nearestTo(path))) {
    const text = (await project.read(file))!;
    if (text.length > MAX_FILE_CHARS) notSearched.push(file);
    else found.set(file, searchFile(file, text, wanted));
  }
  const packageUses = [...found].flatMap(([file, { packageLines }]) => packageLines.map((line) => ({ file, line })));
  found.delete(path);
  return {
    takenOut: takenOut.map((part) => {
      const uses = findUses(part, found);
      return { ...part, uses: uses.slice(0, MAX_USES), more: Math.max(0, uses.length - MAX_USES) };
    }),
    packageUses: packageUses.slice(0, MAX_PACKAGE_USES),
    morePackageUses: Math.max(0, packageUses.length - MAX_PACKAGE_USES),
    notSearched,
  };
}

function canSearch(file: string): boolean {
  const parts = file.split('/');
  const name = parts.at(-1)!;
  // The names in a package.json are about packages. findSupported reads it.
  if (parts.includes('node_modules') || name === 'package.json' || LOCKFILES.includes(name)) return false;
  return isCodeFile(file) || OTHER_FILES.test(file);
}

/** Files in the same folder first, then the ones that are fewest steps away. */
function nearestTo(path: string): (a: string, b: string) => number {
  const steps = (file: string) => relative(dirname(path), file).split('/').length;
  return (a, b) => steps(a) - steps(b) || (a < b ? -1 : 1);
}

function findUses({ name }: TakenOut, found: ReadonlyMap<string, FoundInFile>): Use[] {
  // Nobody writes these names. What counts is who imports the file.
  const isWhole = name === 'default' || name.startsWith('* from ');
  const uses = [...found].flatMap(([file, { names, importLines }]) => {
    const lines = isWhole ? importLines : (names.get(name) ?? []);
    return lines.map((line) => ({ file, line, importsIt: importLines.length > 0 }));
  });
  return uses.sort((a, b) => Number(b.importsIt) - Number(a.importsIt));
}

function searchFile(file: string, text: string, { path, names, packageName }: Wanted): FoundInFile {
  const found: FoundInFile = { names: new Map(), packageLines: [], importLines: [] };
  const add = (lines: number[], line: number) => {
    if (lines.at(-1) !== line) lines.push(line);
  };
  for (const { value, line, isQuoted } of readWords(file, text)) {
    if (names.has(value)) {
      const lines = found.names.get(value) ?? [];
      found.names.set(value, lines);
      add(lines, line);
    }
    if (!isQuoted) continue;
    if (packageName !== null && (value === packageName || value.startsWith(`${packageName}/`))) add(found.packageLines, line);
    if (leadsTo(value, file, path)) add(found.importLines, line);
  }
  return found;
}

interface Word {
  value: string;
  line: number;
  isQuoted: boolean;
}

/** Every name and every quoted text of a file. Comments are left out when the file can be read as code. */
function readWords(file: string, text: string): Word[] {
  const code: Code | null = readCode(file, text);
  if (code !== null) {
    return code.tokens.flatMap(({ text: source, value, line }) => (value === null ? [] : [{ value, line, isQuoted: /^["'`]/.test(source) }]));
  }
  return text.split('\n').flatMap((content, i) => {
    const words = (content.match(/[\w$]+/g) ?? []).map((value) => ({ value, line: i + 1, isQuoted: false }));
    const quoted = [...content.matchAll(/(["'`])([^"'`]*)\1/g)].map(([, , value]) => ({ value: value!, line: i + 1, isQuoted: true }));
    return [...words, ...quoted];
  });
}

/** Whether a relative import in one file means the other file. The ending can be left out, and so can `/index`. */
function leadsTo(imported: string, from: string, to: string): boolean {
  if (!/^\.\.?(?:\/|$)/.test(imported)) return false;
  const bare = (path: string) => path.replace(/(?:\.d)?\.[cm]?[jt]sx?$/, '').replace(/(?:^|\/)index$/, '');
  const target = join(dirname(from), imported);
  return bare(target === '.' ? '' : target.replace(/\/$/, '')) === bare(to);
}

/** What each package.json from the changed file's folder up to the root says about the package. */
async function findSupported(request: FactsRequest, signal: AbortSignal | undefined): Promise<Supported[]> {
  const { project, path, packageName } = request;
  if (packageName === null) return [];
  const supported: Supported[] = [];
  for (const folder of foldersUpFrom(dirname(path))) {
    const file = join(folder, 'package.json');
    const text = await project.read(file);
    if (text === null) continue;
    for (const { section, range } of readRanges(text, packageName)) {
      const line = findLine(text, section, packageName);
      supported.push({ file, line, section, range, ...(await checkRange(request, packageName, range, signal)) });
    }
  }
  return supported;
}

function readRanges(text: string, packageName: string): { section: string; range: string }[] {
  let manifest: Record<string, unknown>;
  try {
    manifest = Object(JSON.parse(text)) as Record<string, unknown>;
  } catch {
    return [];
  }
  return SECTIONS.flatMap((section) => {
    const wanted = Object(manifest[section]) as Record<string, unknown>;
    const range = Object.hasOwn(wanted, packageName) ? wanted[packageName] : undefined;
    return typeof range === 'string' ? [{ section, range }] : [];
  });
}

/** The line of the package in its section of a package.json. */
function findLine(text: string, section: string, packageName: string): number {
  const lines = text.split('\n');
  const start = lines.findIndex((line) => line.includes(`"${section}"`));
  const offset = lines.slice(Math.max(0, start)).findIndex((line) => line.includes(`"${packageName}"`));
  return Math.max(0, start) + Math.max(0, offset) + 1;
}

/** Asks npm which versions the range allows, and looks for one that was published before the fix. */
async function checkRange(
  { fixedAt }: FactsRequest,
  packageName: string,
  range: string,
  signal: AbortSignal | undefined,
): Promise<Pick<Supported, 'allowsOld' | 'because'>> {
  const unknown = (because: string) => ({ allowsOld: null, because });
  // yarn can write the range as npm:^1.2.3.
  const wanted = range.replace(/^npm:(?=[\d^~<>=*])/, '');
  if (!isRange(wanted)) return unknown('it is not a range of versions');
  if (fixedAt === null) return unknown('the log does not say when the bug was fixed');
  try {
    const publishedAt = await readPublishDates(packageName, signal);
    // npm does not always list them from low to high.
    const allowed = (await readVersionsInRange(packageName, wanted, signal)).sort((a, b) => compare(a, b));
    const old = allowed.filter((version) => Date.parse(publishedAt[version] ?? '') < Date.parse(fixedAt));
    if (allowed.length === 0) return unknown('no published version matches it');
    if (old.length === 0) return { allowsOld: false, because: `every version it allows was published after the fix, from ${allowed[0]} on` };
    return { allowsOld: true, because: `it allows versions from before the fix, from ${old[0]} to ${old.at(-1)}` };
  } catch (error) {
    if (error instanceof WaitError || signal?.aborted) throw error;
    return unknown(errorText(error));
  }
}
