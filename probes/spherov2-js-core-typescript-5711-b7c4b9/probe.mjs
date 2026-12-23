import ts from 'typescript';
import { couldNotTell, sleep } from './probe-kit.mjs';

// In-memory project: ModuleA's inferred type refers to ClassA, which it never imports.
const files = {
  '/proj/globals.d.ts': `
interface Array<T> { length: number; [n: number]: T; }
interface Boolean {} interface Function {} interface IArguments {}
interface CallableFunction extends Function {} interface NewableFunction extends Function {}
interface Number {} interface Object {} interface RegExp {} interface String {}
`,
  '/proj/ClassA.ts': `export default class ClassA {
  public method() { return true; }
}
`,
  '/proj/ModuleB.ts': `import ClassA from './ClassA';
var moduleB = { ClassA: ClassA };
export default moduleB;
`,
  '/proj/ModuleA.ts': `import moduleB from './ModuleB';
var moduleA = { moduleB: moduleB };
export default moduleA;
`,
};

if (typeof ts?.createProgram !== 'function') couldNotTell('no ts.createProgram API');

const has = (name) => Object.prototype.hasOwnProperty.call(files, name);
const outputs = {};
const host = {
  fileExists: has,
  readFile: (name) => (has(name) ? files[name] : undefined),
  getSourceFile: (name, languageVersion) =>
    has(name) ? ts.createSourceFile(name, files[name], languageVersion) : undefined,
  getDefaultLibFileName: () => '/proj/lib.d.ts',
  getCurrentDirectory: () => '/proj',
  getCanonicalFileName: (name) => name,
  useCaseSensitiveFileNames: () => true,
  getNewLine: () => '\n',
  writeFile: (name, text) => { outputs[name] = text; },
};
const options = { declaration: true, module: ts.ModuleKind.CommonJS, noLib: true, types: [] };
const program = ts.createProgram(Object.keys(files), options, host);

const show = (d) => `TS${d.code}: ${ts.flattenDiagnosticMessageText(d.messageText, '\n')}`;

// Setup: the sources themselves must parse, resolve and type-check cleanly.
const setupErrors = [...program.getSyntacticDiagnostics(), ...program.getSemanticDiagnostics()];
if (setupErrors.length) couldNotTell('sources do not type-check: ' + setupErrors.map(show).join('; '));

const result = program.emit();
await sleep(1200);

const find = (suffix) => outputs[Object.keys(outputs).find((name) => name.endsWith(suffix))];
const dts = find('/ModuleA.d.ts');
console.log('emit diagnostics:', result.diagnostics.map(show));
console.log('ModuleA.d.ts:', dts);

if (!find('/ModuleA.js')) couldNotTell('nothing was emitted for ModuleA');

if (result.diagnostics.some((d) => d.code === 4023 && show(d).includes('moduleA'))) {
  console.log('BUG: TS4023 reported for moduleA');
  process.exit(1);
}
if (result.diagnostics.length === 0 && dts && /["']\.\/ClassA["']/.test(dts)) {
  console.log('OK: declaration emitted with a generated reference to ./ClassA');
  process.exit(0);
}
couldNotTell('neither TS4023 nor the expected declaration file was seen');
