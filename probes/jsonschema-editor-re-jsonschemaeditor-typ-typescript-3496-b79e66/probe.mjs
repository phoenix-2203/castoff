import ts from 'typescript';
import { couldNotTell, sleep } from './probe-kit.mjs';

if (typeof ts?.createProgram !== 'function' || typeof ts.createSourceFile !== 'function') {
  couldNotTell('typescript does not expose the compiler API');
}

// Minimal global types, so that no lib file is needed.
const globals = `
interface Array<T> { length: number; [n: number]: T; }
interface Boolean {}
interface Function {}
interface CallableFunction extends Function {}
interface NewableFunction extends Function {}
interface IArguments {}
interface Number {}
interface Object {}
interface RegExp {}
interface String {}
`;

// The first value is valid; the second must be rejected with TS2322.
const usage = `
const good: JSONValue = [1, "a", [2, ["b"]]];
const bad: JSONValue = [[true]];
`;

// Type-checks the source in memory and returns its diagnostics.
function check(declarations) {
  const fileName = '/input.ts';
  const text = globals + declarations + usage;
  const host = {
    getSourceFile: (name, target) =>
      name === fileName ? ts.createSourceFile(name, text, target, true) : undefined,
    getDefaultLibFileName: () => '/lib.d.ts',
    writeFile: () => {},
    getCurrentDirectory: () => '/',
    getDirectories: () => [],
    getCanonicalFileName: (name) => name,
    useCaseSensitiveFileNames: () => true,
    getNewLine: () => '\n',
    fileExists: (name) => name === fileName,
    readFile: (name) => (name === fileName ? text : undefined),
  };
  const program = ts.createProgram([fileName], { noLib: true, noEmit: true, types: [] }, host);
  const file = program.getSourceFile(fileName);
  if (!file) couldNotTell('the in-memory source file was not loaded');
  return [...program.getSyntacticDiagnostics(file), ...program.getSemanticDiagnostics(file)].map(
    (d) => ({ code: d.code, message: ts.flattenDiagnosticMessageText(d.messageText, '\n') }),
  );
}

const onlyBadValueRejected = (diagnostics) =>
  diagnostics.length === 1 && diagnostics[0].code === 2322;

// Setup: the helper-interface workaround must type-check in every version.
const control = check(`
interface JSONArray extends Array<JSONValue> {}
type JSONValue = string | number | JSONArray;
`);
console.log('helper interface:', JSON.stringify(control));
if (!onlyBadValueRejected(control)) {
  couldNotTell('the helper-interface control did not type-check as expected');
}

// The bug: the same type, written directly as a recursive alias.
const direct = check(`
type JSONValue = string | number | Array<JSONValue>;
`);
await sleep(1000);
console.log('direct alias:', JSON.stringify(direct));

// TS2456: "Type alias 'JSONValue' circularly references itself."
if (direct.some((d) => d.code === 2456)) {
  console.log('Bug present: the recursive alias is rejected as circular.');
  process.exit(1);
}
if (onlyBadValueRejected(direct)) {
  console.log('Bug absent: the recursive alias is accepted and checked correctly.');
  process.exit(0);
}
couldNotTell('unexpected diagnostics for the recursive alias');
