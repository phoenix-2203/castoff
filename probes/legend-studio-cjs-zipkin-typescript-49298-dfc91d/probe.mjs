// Default-importing a CommonJS package typed with `export default`, from an ES module,
// with the reported settings (module ESNext + moduleResolution NodeNext).
import ts from 'typescript';
import { couldNotTell, sleep } from './probe-kit.mjs';

const root = '/virtual-probe';
const pkg = `${root}/node_modules/@sindresorhus/is`;
const main = `${root}/main.mts`;
const control = `${root}/control.mts`;
const typings = `${pkg}/dist/index.d.ts`;

// In-memory project; the package is a cut-down copy of the CommonJS @sindresorhus/is@4 typings.
const files = new Map([
  [`${root}/package.json`, '{ "name": "app", "type": "module" }'],
  [`${pkg}/package.json`, '{ "name": "@sindresorhus/is", "version": "4.6.0", "main": "dist/index.js", "types": "dist/index.d.ts" }'],
  [`${pkg}/dist/index.js`, 'module.exports = {};'],
  [typings, `
declare function is(value: unknown): string;
declare namespace is {
  const nullOrUndefined: (value: unknown) => value is null | undefined;
  const emptyObject: (value: unknown) => boolean;
}
export declare const marker: number;
export default is;
`],
  [main, `
import is from '@sindresorhus/is';
is.nullOrUndefined('something');
is.emptyObject({});
`],
  // Must give exactly one error: the package resolves, is typed, and checking is on.
  [control, `
import { marker } from '@sindresorhus/is';
marker.toFixed();
export const wrong: string = marker;
`],
]);

const options = {
  module: ts.ModuleKind.ESNext,
  target: ts.ScriptTarget.ESNext,
  moduleResolution: ts.ModuleResolutionKind.NodeNext,
  allowSyntheticDefaultImports: true,
  esModuleInterop: true,
  strict: true,
  noEmit: true,
  lib: ['lib.esnext.d.ts'],
  types: [],
};

const base = ts.createCompilerHost(options);
const isVirtual = (path) => path === root || path.startsWith(`${root}/`);
const host = {
  ...base,
  getCurrentDirectory: () => root,
  fileExists: (path) => (isVirtual(path) ? files.has(path) : base.fileExists(path)),
  readFile: (path) => (isVirtual(path) ? files.get(path) : base.readFile(path)),
  directoryExists: (path) =>
    isVirtual(path)
      ? [...files.keys()].some((file) => file.startsWith(`${path}/`))
      : base.directoryExists(path),
  getDirectories: (path) => (isVirtual(path) ? [] : base.getDirectories(path)),
  realpath: (path) => (isVirtual(path) ? path : base.realpath(path)),
  getSourceFile: (path, languageVersionOrOptions, ...rest) => {
    if (!isVirtual(path)) return base.getSourceFile(path, languageVersionOrOptions, ...rest);
    const text = files.get(path);
    return text === undefined
      ? undefined
      : ts.createSourceFile(path, text, languageVersionOrOptions, true);
  },
};

const program = ts.createProgram([main, control], options, host);
const check = (path) =>
  program.getSemanticDiagnostics(program.getSourceFile(path)).map((diagnostic) => ({
    code: diagnostic.code,
    text: ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n'),
  }));

if (!program.getSourceFile(typings)) couldNotTell('the package typings were not resolved');
if (program.getSyntacticDiagnostics().length > 0) couldNotTell('the test files do not parse');
if (program.getSourceFile(main).impliedNodeFormat !== ts.ModuleKind.ESNext) {
  couldNotTell('the importing file is not treated as an ES module');
}
const controlErrors = check(control);
if (controlErrors.length !== 1 || controlErrors[0].code !== 2322) {
  couldNotTell('the control file did not give its one expected error', controlErrors);
}

const errors = check(main);
await sleep(1000);
console.log('errors for the default import:', errors);

if (errors.length === 0) {
  console.log('BUG ABSENT: the default import has the members of the default export');
  process.exit(0);
}
const isBugError = ({ code, text }) =>
  code === 2339 && /'(nullOrUndefined|emptyObject)' does not exist on type 'typeof import\(/.test(text);
if (errors.length === 2 && errors.every(isBugError)) {
  console.log('BUG PRESENT: the default import has the type of the whole module namespace');
  process.exit(1);
}
couldNotTell('unexpected errors for the default import');
