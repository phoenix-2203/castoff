import { extname } from 'node:path';
import { parse } from '@babel/parser';
import type { ParserPlugin } from '@babel/parser';
import type { Node } from '@babel/types';

/** Something in a file that another file can use by its name. */
export interface NamedPart {
  kind: 'export' | 'object key' | 'type member';
  /** `default` for a default export and for `module.exports =`. `* from './x'` for everything of another file. */
  name: string;
}

export interface Token {
  /** As it is in the file. */
  text: string;
  /** The name, or what is between the quotes. Null for anything else. */
  value: string | null;
  line: number;
}

export interface Code {
  /** Without the comments. */
  tokens: Token[];
  parts: NamedPart[];
}

const TYPESCRIPT: readonly ParserPlugin[][] = [
  ['typescript', 'decorators', 'decoratorAutoAccessors'],
  ['typescript', 'decorators-legacy'],
];
const TYPESCRIPT_JSX = TYPESCRIPT.map((plugins): ParserPlugin[] => ['jsx', ...plugins]);
const JAVASCRIPT: readonly ParserPlugin[][] = [['jsx', 'flow', 'decorators', 'decoratorAutoAccessors'], ...TYPESCRIPT_JSX];

/** What can be in a file, tried in this order. */
const PLUGINS: Record<string, readonly ParserPlugin[][]> = {
  '.ts': TYPESCRIPT,
  '.mts': TYPESCRIPT,
  '.cts': TYPESCRIPT,
  '.tsx': TYPESCRIPT_JSX,
  '.js': JAVASCRIPT,
  '.jsx': JAVASCRIPT,
  '.mjs': JAVASCRIPT,
  '.cjs': JAVASCRIPT,
};

export function isCodeFile(path: string): boolean {
  return Object.hasOwn(PLUGINS, extname(path));
}

/** Reads a JavaScript or TypeScript file without running it. Null when it is something else, or cannot be read. */
export function readCode(path: string, text: string): Code | null {
  for (const plugins of PLUGINS[extname(path)] ?? []) {
    try {
      const file = parse(text, { sourceType: 'unambiguous', errorRecovery: true, tokens: true, plugins });
      return { tokens: readTokens(text, file.tokens as RawToken[]), parts: [...readParts(file.program)] };
    } catch {
      // Not this kind of code. The next one may fit.
    }
  }
  return null;
}

/** Whether two versions of a file are the same apart from comments and white space. */
export function isSameCode(before: Code, after: Code): boolean {
  const { tokens } = after;
  return before.tokens.length === tokens.length && before.tokens.every(({ text }, i) => text === tokens[i]!.text);
}

export interface TakenOut extends NamedPart {
  /** How often the file still has a part of this kind and name. */
  left: number;
}

/** The parts that the first version has more often than the second. */
export function findTakenOut(before: Code, after: Code): TakenOut[] {
  const counted = countParts(after);
  return [...countParts(before)].flatMap(([key, { part, times }]) => {
    const left = counted.get(key)?.times ?? 0;
    return left < times ? [{ ...part, left }] : [];
  });
}

function countParts({ parts }: Code): Map<string, { part: NamedPart; times: number }> {
  const counted = new Map<string, { part: NamedPart; times: number }>();
  for (const part of parts) {
    const key = JSON.stringify([part.kind, part.name]);
    counted.set(key, { part, times: (counted.get(key)?.times ?? 0) + 1 });
  }
  return counted;
}

interface RawToken {
  type: string | { label: string };
  value?: unknown;
  start: number;
  end: number;
  loc: { start: { line: number } };
}

/** Names of private members, and text between JSX tags, are not names that another file can use. */
const NOT_NAMES = new Set(['#name', 'jsxText']);

function readTokens(text: string, tokens: readonly RawToken[]): Token[] {
  return tokens.flatMap(({ type, value, start, end, loc }) => {
    // A comment is the only token whose type is a plain string.
    if (typeof type === 'string') return [];
    const source = text.slice(start, end);
    const isName = typeof value === 'string' && !NOT_NAMES.has(type.label);
    return [{ text: type.label === 'jsxText' ? source.replace(/\s+/g, ' ') : source, value: isName ? value : null, line: loc.start.line }];
  });
}

type PartReaders = { [Type in Node['type']]?: (node: Extract<Node, { type: Type }>) => NamedPart[] };

const exported = (names: readonly string[]) => names.map((name): NamedPart => ({ kind: 'export', name }));
const members = (nodes: readonly Node[]) => nodes.flatMap(memberName).map((name): NamedPart => ({ kind: 'type member', name }));

const PART_READERS: PartReaders = {
  ExportNamedDeclaration: ({ declaration, specifiers }) =>
    exported([...(declaration ? declaredNames(declaration) : []), ...specifiers.flatMap(({ exported: name }) => keyName(name, false))]),
  ExportDefaultDeclaration: () => exported(['default']),
  ExportAllDeclaration: ({ source }) => exported([`* from '${source.value}'`]),
  TSExportAssignment: () => exported(['default']),
  AssignmentExpression: ({ left }) => exported(commonJsName(left)),
  ObjectExpression: ({ properties }) => properties.flatMap(memberName).map((name): NamedPart => ({ kind: 'object key', name })),
  ObjectTypeAnnotation: ({ properties }) => members(properties),
  TSInterfaceBody: ({ body }) => members(body),
  TSTypeLiteral: ({ members: all }) => members(all),
  TSEnumBody: ({ members: all }) => members(all),
  ClassBody: ({ body }) => members(body),
  TSParameterProperty: ({ accessibility, parameter }) => (accessibility === 'private' ? [] : members([parameter])),
};

function* readParts(node: Node): Generator<NamedPart> {
  const read = PART_READERS[node.type] as ((node: Node) => NamedPart[]) | undefined;
  if (read !== undefined) yield* read(node);
  for (const child of childrenOf(node)) yield* readParts(child);
}

function childrenOf(node: Node): Node[] {
  const isNode = (value: unknown): value is Node => typeof (value as { type?: unknown } | null)?.type === 'string';
  const fields = Object.entries(node).filter(([key]) => !key.endsWith('Comments'));
  return fields.flatMap(([, value]) => value as unknown).filter(isNode);
}

/** The name of a member of an object, class, interface or enum. None when it is private or worked out at run time. */
function memberName(node: Node): string[] {
  if ('accessibility' in node && node.accessibility === 'private') return [];
  if (node.type === 'AssignmentPattern') return memberName(node.left);
  if (node.type === 'Identifier') return [node.name];
  if (node.type === 'TSEnumMember') return keyName(node.id, false);
  if (!('key' in node) || (node.type === 'ClassMethod' && node.kind === 'constructor')) return [];
  return keyName(node.key as Node, 'computed' in node && node.computed === true);
}

function keyName(key: Node, isComputed: boolean): string[] {
  if (key.type === 'StringLiteral') return [key.value];
  return key.type === 'Identifier' && !isComputed ? [key.name] : [];
}

function declaredNames(node: Node): string[] {
  if (node.type === 'VariableDeclaration') return node.declarations.flatMap(({ id }) => patternNames(id));
  return 'id' in node && node.id ? patternNames(node.id as Node) : [];
}

/** The variables that a destructuring makes. */
function patternNames(node: Node): string[] {
  switch (node.type) {
    case 'Identifier':
      return [node.name];
    case 'ObjectPattern':
      return node.properties.flatMap((property) => patternNames(property.type === 'RestElement' ? property : property.value));
    case 'ArrayPattern':
      return node.elements.flatMap((element) => (element === null ? [] : patternNames(element)));
    case 'AssignmentPattern':
      return patternNames(node.left);
    case 'RestElement':
      return patternNames(node.argument);
    default:
      return [];
  }
}

/** `exports.name`, `module.exports.name`, or `module.exports` itself, which is the whole of what the file gives. */
function commonJsName(node: Node): string[] {
  if (isModuleExports(node)) return ['default'];
  if (node.type !== 'MemberExpression') return [];
  const isExports = node.object.type === 'Identifier' && node.object.name === 'exports';
  return isExports || isModuleExports(node.object) ? keyName(node.property, node.computed) : [];
}

function isModuleExports(node: Node): boolean {
  if (node.type !== 'MemberExpression' || node.object.type !== 'Identifier') return false;
  return node.object.name === 'module' && keyName(node.property, node.computed)[0] === 'exports';
}
