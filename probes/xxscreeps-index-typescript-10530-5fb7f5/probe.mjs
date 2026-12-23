import ts from 'typescript';
import { couldNotTell, sleep } from './probe-kit.mjs';

const FILE = '/sample.ts';

// Minimal globals, so that no lib file has to be loaded.
const GLOBALS = `
interface Array<T> { length: number; [n: number]: T; }
interface Boolean {} interface Function {} interface IArguments {}
interface CallableFunction {} interface NewableFunction {}
interface Number {} interface Object {} interface RegExp {}
interface String {} interface Symbol {}
`;

const shapes = (key) => `
interface Square { ${key}: "square"; size: number; }
interface Rectangle { ${key}: "rectangle"; width: number; height: number; }
interface Circle { ${key}: "circle"; radius: number; }
type Shape = Square | Rectangle | Circle;
`;

const area = (discriminant) => `
function area(s: Shape) {
  switch (${discriminant}) {
    case "square": return s.size * s.size;
    case "rectangle": return s.width * s.height;
    case "circle": return s.radius * s.radius;
  }
}
`;

const STRING_KEY = shapes('kind');
const SYMBOL_KEY = 'declare const Variant: unique symbol;' + shapes('[Variant]');

// Type checks one in-memory file and returns its errors.
function check(code) {
  const text = GLOBALS + code;
  const options = { noLib: true, types: [], strict: false, noEmit: true, target: ts.ScriptTarget.ES2015 };
  const host = {
    getSourceFile: (name, target) =>
      name === FILE ? ts.createSourceFile(name, text, target, true) : undefined,
    getDefaultLibFileName: () => '/lib.d.ts',
    writeFile: () => {},
    getCurrentDirectory: () => '/',
    getDirectories: () => [],
    getCanonicalFileName: (name) => name,
    useCaseSensitiveFileNames: () => true,
    getNewLine: () => '\n',
    fileExists: (name) => name === FILE,
    readFile: (name) => (name === FILE ? text : undefined),
  };
  const program = ts.createProgram([FILE], options, host);
  const file = program.getSourceFile(FILE);
  if (!file) couldNotTell('the sample was not loaded');
  return [...program.getSyntacticDiagnostics(file), ...program.getSemanticDiagnostics(file)].map(
    (d) => `TS${d.code}: ${ts.flattenDiagnosticMessageText(d.messageText, '\n')}`,
  );
}

// Decides on one bracket-notation sample; returns only when it narrowed.
function judge(label, errors) {
  console.log(`${label}:`, errors.length ? errors : 'no errors');
  if (errors.length === 0) return;
  if (errors.every((e) => e.startsWith('TS2339:'))) {
    console.log(`BUG PRESENT: ${label} does not narrow the union`);
    process.exit(1);
  }
  couldNotTell(`${label} gave errors other than TS2339`);
}

// Setup: dot access narrows, and a missing narrowing is reported as TS2339.
const dot = check(STRING_KEY + area('s.kind'));
if (dot.length) couldNotTell('dot access should compile without errors', dot);
const unnarrowed = check(STRING_KEY + 'function f(s: Shape) { return s.size; }');
if (unnarrowed.length !== 1 || !unnarrowed[0].startsWith('TS2339:')) {
  couldNotTell('access without narrowing should give one TS2339', unnarrowed);
}

const stringErrors = check(STRING_KEY + area("s['kind']"));
await sleep(1000);
judge("switch (s['kind'])", stringErrors);

// Setup: this version knows unique symbols as property keys.
const symbolSetup = check(
  SYMBOL_KEY + 'function f(s: Shape) { const v: "square" | "rectangle" | "circle" = s[Variant]; return v; }',
);
if (symbolSetup.length) couldNotTell('a unique symbol key should be usable', symbolSetup);

const symbolErrors = check(SYMBOL_KEY + area('s[Variant]'));
await sleep(1000);
judge('switch (s[Variant])', symbolErrors);

console.log('BUG ABSENT: bracket notation narrows the union like dot access');
process.exit(0);
