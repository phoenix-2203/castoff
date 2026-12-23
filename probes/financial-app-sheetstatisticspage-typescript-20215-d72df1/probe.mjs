// Is `new Date(x)` with x of type `Date | string` accepted by the type checker?
import ts from 'typescript';
import { couldNotTell, sleep } from './probe-kit.mjs';

// In-memory sources. The control must give exactly one error: the deliberate one.
const files = {
  '/virtual/control.ts': `export {};
const fromString = new Date("2017-11-22" as string);
const year: number = fromString.getFullYear();
const deliberate: number = "text";
`,
  '/virtual/case.ts': `export {};
interface Foo {
  publishDate: Date | string;
}
const source: Foo = { publishDate: new Date() };
const target = new Date(source.publishDate);
`,
};

// ES2015, because older targets really do convert a Date argument through a string.
const options = { target: ts.ScriptTarget.ES2015, strict: true, noEmit: true, types: [] };
const host = ts.createCompilerHost(options);
const { getSourceFile, fileExists, readFile } = host;
host.getSourceFile = (name, ...rest) =>
  name in files
    ? ts.createSourceFile(name, files[name], ts.ScriptTarget.ES2015, true)
    : getSourceFile.call(host, name, ...rest);
host.fileExists = (name) => name in files || fileExists.call(host, name);
host.readFile = (name) => files[name] ?? readFile.call(host, name);

const program = ts.createProgram(Object.keys(files), options, host);

function errorsIn(name) {
  const file = program.getSourceFile(name);
  if (!file) couldNotTell(`${name} was not loaded`);
  return [...program.getSyntacticDiagnostics(file), ...program.getSemanticDiagnostics(file)].map((d) => ({
    code: d.code,
    line: file.getLineAndCharacterOfPosition(d.start).line + 1,
    text: ts.flattenDiagnosticMessageText(d.messageText, '\n'),
  }));
}

const setupErrors = [...program.getOptionsDiagnostics(), ...program.getGlobalDiagnostics()];
if (setupErrors.length > 0) {
  couldNotTell('compiler setup failed', ts.flattenDiagnosticMessageText(setupErrors[0].messageText, '\n'));
}

const control = errorsIn('/virtual/control.ts');
if (control.length !== 1 || control[0].code !== 2322 || control[0].line !== 4) {
  couldNotTell('the control file did not give just its one deliberate error', control);
}

const errors = errorsIn('/virtual/case.ts');
await sleep(1000);
console.log('errors for new Date(Date | string):', errors);

if (errors.length === 0) {
  console.log('BUG ABSENT: the call is accepted');
  process.exit(0);
}

// 2345: argument not assignable. 2769: no overload matches (wording of newer versions).
const rejected = errors.every(
  (e) => e.line === 6 && (e.code === 2345 || e.code === 2769) && /string \| Date|Date \| string/.test(e.text),
);
if (rejected) {
  console.log('BUG PRESENT: the call is rejected');
  process.exit(1);
}
couldNotTell('the case file failed with other errors');
