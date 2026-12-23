import ts from 'typescript';
import { couldNotTell, sleep } from './probe-kit.mjs';

if (typeof ts?.createProgram !== 'function') couldNotTell('typescript has no createProgram');

// In-memory sources; only the lib files are read from disk.
const sources = {
  // Each statement but the last must compile; the last proves that errors are reported.
  '/control.ts': `export {};
const a: Date = new Date("2017-11-22T04:08:13.477Z");
const n: number = "not a number";
`,
  '/bug.ts': `export {};
interface Foo {
  publishDate: Date | string;
}
const source: Foo = { publishDate: new Date() };
const target = new Date(source.publishDate);
const check: Date = target;
`,
};

const options = { target: ts.ScriptTarget.ES2015, noEmit: true, types: [] };
const host = ts.createCompilerHost(options);
const { getSourceFile, fileExists, readFile } = host;
host.getSourceFile = (name, ...rest) =>
  name in sources
    ? ts.createSourceFile(name, sources[name], rest[0], true)
    : getSourceFile.call(host, name, ...rest);
host.fileExists = (name) => name in sources || fileExists.call(host, name);
host.readFile = (name) => sources[name] ?? readFile.call(host, name);

const program = ts.createProgram(Object.keys(sources), options, host);

function check(name) {
  const file = program.getSourceFile(name);
  if (!file) couldNotTell(`${name} was not loaded`);
  return [...program.getSyntacticDiagnostics(file), ...program.getSemanticDiagnostics(file)].map((d) => ({
    code: d.code,
    line: file.getLineAndCharacterOfPosition(d.start ?? 0).line + 1,
    text: ts.flattenDiagnosticMessageText(d.messageText, '\n'),
  }));
}

const control = check('/control.ts');
console.log('control diagnostics:', control);
if (control.length !== 1 || control[0].code !== 2322 || control[0].line !== 3) {
  couldNotTell('the control file did not give exactly the one expected error');
}

const errors = check('/bug.ts');
await sleep(1200);
console.log('diagnostics for new Date(Date | string):', errors);

if (errors.length === 0) {
  console.log('The union argument was accepted: bug absent.');
  process.exit(0);
}
// 2345: argument not assignable. 2769: no overload matches (wording of newer versions).
if (errors.every((e) => e.line === 6 && (e.code === 2345 || e.code === 2769))) {
  console.log('The union argument was rejected: bug present.');
  process.exit(1);
}
couldNotTell('unexpected diagnostics');
