import ts from 'typescript';
import { couldNotTell, sleep } from './probe-kit.mjs';

if (typeof ts?.createProgram !== 'function') {
  couldNotTell('typescript does not expose the compiler API');
}

// Minimal global types, so that no lib file is needed.
const source = (body) => `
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

type stringType1 = "foo" | "bar";
type stringType2 = "baz" | "bar";
interface Temp1 { getValue(name: stringType1): void; }
interface Temp2 { getValue(name: stringType2): void; }
${body}
`;

// Type-checks one in-memory file and returns its errors.
function check(body) {
  const fileName = '/input.ts';
  const text = source(body);
  const host = {
    getSourceFile: (name, languageVersion) =>
      name === fileName ? ts.createSourceFile(name, text, languageVersion, true) : undefined,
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

// Setup: "bar" is valid for each member alone, and a bad argument is rejected.
const valid = check(`
function one(t: Temp1) { t.getValue("bar"); }
function two(t: Temp2) { t.getValue("bar"); }
`);
if (valid.length > 0) {
  couldNotTell(`calls on the single interfaces failed: ${JSON.stringify(valid)}`);
}
const invalid = check('function bad(t: Temp1) { t.getValue("nope"); }');
if (invalid.length !== 1 || invalid[0].code !== 2345) {
  couldNotTell(`a bad argument was not rejected as expected: ${JSON.stringify(invalid)}`);
}

// The bug: the same call on the union of both interfaces.
const errors = check('function test(t: Temp1 | Temp2) { t.getValue("bar"); }');
await sleep(1200);
console.log('errors for the call on Temp1 | Temp2:', JSON.stringify(errors));

if (errors.length === 0) {
  console.log('the call on the union type was accepted: bug absent');
  process.exit(0);
}
// TS2349: "Cannot invoke an expression whose type lacks a call signature"
if (errors.every((e) => e.code === 2349)) {
  console.log('the call on the union type was rejected as not callable: bug present');
  process.exit(1);
}
couldNotTell('the call on the union type failed with an unrelated error');
