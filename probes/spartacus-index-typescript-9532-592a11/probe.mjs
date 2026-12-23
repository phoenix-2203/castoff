import ts from 'typescript';
import { couldNotTell, sleep } from './probe-kit.mjs';

const baseFiles = {
  '/lib.d.ts': `
    interface Array<T> { length: number; [n: number]: T }
    interface Boolean {} interface Function {} interface CallableFunction {} interface NewableFunction {}
    interface IArguments {} interface Number {} interface Object {} interface RegExp {} interface String {}`,
  '/original.ts': 'export interface Foo { original: number }',
  '/reexport.ts': 'export * from "./original";',
  '/use.ts': `
    import { Foo } from "./reexport";
    declare const foo: Foo;
    export const a: number = foo.original;
    export const b: string = foo.added;`,
};

const augment = (target) => ({
  '/augment.ts': `
    import * as ns from "${target}";
    declare module "${target}" { interface Foo { added: string } }
    export declare const unused: ns.Foo;`,
});

// Type-checks in-memory files; returns errors as "file code text-at-error".
function check(extraFiles) {
  const files = { ...baseFiles, ...extraFiles };
  const has = (name) => Object.prototype.hasOwnProperty.call(files, name);
  const host = {
    getSourceFile: (name, target) =>
      has(name) ? ts.createSourceFile(name, files[name], target, true) : undefined,
    fileExists: has,
    readFile: (name) => (has(name) ? files[name] : undefined),
    writeFile: () => {},
    getDefaultLibFileName: () => '/lib.d.ts',
    getCurrentDirectory: () => '/',
    getDirectories: () => [],
    getCanonicalFileName: (name) => name,
    useCaseSensitiveFileNames: () => true,
    getNewLine: () => '\n',
  };
  const options = {
    noLib: true,
    noEmit: true,
    types: [],
    target: ts.ScriptTarget.ES2015,
    module: ts.ModuleKind.CommonJS,
  };
  const program = ts.createProgram(Object.keys(files), options, host);
  const errors = [];
  for (const name of Object.keys(files)) {
    const file = program.getSourceFile(name);
    if (!file) couldNotTell(`${name} was not loaded`);
    for (const d of [...program.getSyntacticDiagnostics(file), ...program.getSemanticDiagnostics(file)]) {
      console.log(`  ${name}: TS${d.code} ${ts.flattenDiagnosticMessageText(d.messageText, ' ')}`);
      errors.push(`${name} ${d.code} ${files[name].substr(d.start, d.length)}`);
    }
  }
  return errors;
}

// Setup: without an augmentation only `added` is missing through the re-export.
console.log('no augmentation:');
const plain = check({});
if (plain.length !== 1 || plain[0] !== '/use.ts 2339 added') {
  couldNotTell(`unexpected errors without augmentation: ${JSON.stringify(plain)}`);
}

// Setup: augmenting the original module directly merges fine.
console.log('augmenting the original module:');
const direct = check(augment('./original'));
if (direct.length !== 0) {
  couldNotTell(`direct augmentation does not work: ${JSON.stringify(direct)}`);
}

// The bug: augment through the module that has `export *`.
console.log('augmenting the re-exporting module:');
const viaReexport = check(augment('./reexport'));
await sleep(1200);

if (viaReexport.length === 0) {
  console.log('Both original and added members are visible: merged.');
  process.exit(0);
}
if (viaReexport.length === 1 && viaReexport[0] === '/use.ts 2339 original') {
  console.log('Only the added member is visible, with no error on the augmentation: shadowed.');
  process.exit(1);
}
if (viaReexport.some((e) => e.startsWith('/augment.ts '))) {
  console.log('The compiler reports an error on the augmentation instead of shadowing silently.');
  process.exit(0);
}
couldNotTell(`unexpected errors: ${JSON.stringify(viaReexport)}`);
