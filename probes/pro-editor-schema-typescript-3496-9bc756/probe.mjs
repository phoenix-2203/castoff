import ts from 'typescript';
import { couldNotTell, sleep } from './probe-kit.mjs';

const CIRCULAR_ALIAS = 2456; // "Type alias '...' circularly references itself."
const NOT_ASSIGNABLE = 2322; // "Type '...' is not assignable to type '...'."

if (typeof ts?.createProgram !== 'function') couldNotTell('typescript has no createProgram');

// Type-checks one in-memory file against the default library.
function check(text) {
  const fileName = 'probe-input.ts';
  const options = { noEmit: true, types: [] };
  const host = ts.createCompilerHost(options);
  const readSourceFile = host.getSourceFile.bind(host);
  host.getSourceFile = (name, target, ...rest) =>
    name === fileName ? ts.createSourceFile(name, text, target) : readSourceFile(name, target, ...rest);
  const program = ts.createProgram([fileName], options, host);
  const file = program.getSourceFile(fileName);
  if (!file) couldNotTell('the in-memory file was not loaded');
  return [...program.getSyntacticDiagnostics(file), ...program.getSemanticDiagnostics(file)].map((d) => ({
    code: d.code,
    message: ts.flattenDiagnosticMessageText(d.messageText, '\n'),
  }));
}

// Setup: with helper interfaces the same type works, and only the wrong value is reported.
const control = check(`
interface PlainObject { [key: string]: Plain }
interface PlainArray extends Array<Plain> {}
type Plain = string | number | PlainObject | PlainArray;
var good: Plain = { a: [1, 'b', { c: [2] }] };
var bad: Plain = true;
`);
console.log('control diagnostics:', control);
if (control.length !== 1 || control[0].code !== NOT_ASSIGNABLE) {
  couldNotTell('the control file did not give exactly one "not assignable" error');
}

// The bug: the alias refers to itself directly through Array<...>.
const seen = check(`
type JSONValue = string | number | { [key: string]: JSONValue } | Array<JSONValue>;
var good: JSONValue = { a: [1, 'b', { c: [2] }] };
`);
await sleep(1000);
console.log('recursive alias diagnostics:', seen);

if (seen.some((d) => d.code === CIRCULAR_ALIAS)) {
  console.log('BUG PRESENT: the recursive alias is rejected as circular');
  process.exit(1);
}
if (seen.length === 0) {
  console.log('BUG ABSENT: the recursive alias is accepted');
  process.exit(0);
}
couldNotTell('the recursive alias gave other errors than the circular reference one');
