import ts from 'typescript';
import { couldNotTell, sleep } from './probe-kit.mjs';

if (typeof ts?.createProgram !== 'function' || typeof ts.createSourceFile !== 'function') {
  couldNotTell('typescript does not expose the compiler API');
}

// The global types the compiler insists on, so that no lib file is needed.
const GLOBALS = `
interface Array<T> { length: number; [n: number]: T; }
interface Boolean {}
interface CallableFunction {}
interface Function {}
interface IArguments {}
interface NewableFunction {}
interface Number {}
interface Object {}
interface RegExp {}
interface String {}
`;

// Nodelist is structurally identical to its base class Node.
const CLASSES = `
class Node { length = 0; }
class Nodelist extends Node {}
`;

/** Type checks the code in memory and returns the errors as { code, text }. */
function check(code) {
  const files = { '/globals.d.ts': GLOBALS, '/main.ts': CLASSES + code };
  const host = {
    getSourceFile: (name, target) =>
      name in files ? ts.createSourceFile(name, files[name], target) : undefined,
    getDefaultLibFileName: () => '/lib.d.ts',
    writeFile: () => {},
    getCurrentDirectory: () => '/',
    getDirectories: () => [],
    getCanonicalFileName: (name) => name,
    useCaseSensitiveFileNames: () => true,
    getNewLine: () => '\n',
    fileExists: (name) => name in files,
    readFile: (name) => files[name],
  };
  const options = { noLib: true, noEmit: true, types: [], target: ts.ScriptTarget.ES2015 };
  const program = ts.createProgram(Object.keys(files), options, host);
  return [
    ...program.getSyntacticDiagnostics(),
    ...program.getGlobalDiagnostics(),
    ...program.getSemanticDiagnostics(),
  ].map((d) => ({ code: d.code, text: ts.flattenDiagnosticMessageText(d.messageText, '\n') }));
}

// Setup: without narrowing, a real member is accepted and only an unknown one is an error.
const control = check(`
function control<T extends Node>(node: T): void {
  node.length = 0;
  node.missing = 0;
}
`);
console.log('control errors:', control);
if (control.length !== 1 || control[0].code !== 2339 || !control[0].text.includes("'missing'")) {
  couldNotTell('the control code did not give exactly the one expected error');
}

const errors = check(`
function finish<T extends Node>(node: T): void {
  if (!(node instanceof Nodelist)) {
    node.length = 0;
  }
}
`);
await sleep(1000);
console.log('errors after negated instanceof:', errors);

if (errors.length === 0) {
  console.log('BUG ABSENT: node keeps its base type in the negated instanceof branch');
  process.exit(0);
}
if (errors.length === 1 && errors[0].code === 2339 && /'length'.*'never'/.test(errors[0].text)) {
  console.log("BUG PRESENT: node was narrowed to 'never' in the negated instanceof branch");
  process.exit(1);
}
couldNotTell('unexpected compiler errors');
