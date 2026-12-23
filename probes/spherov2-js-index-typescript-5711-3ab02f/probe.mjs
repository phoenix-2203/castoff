import ts from 'typescript';
import { couldNotTell, sleep } from './probe-kit.mjs';

// ModuleA's inferred type mentions ClassA, which ModuleA itself never imports.
const files = {
  '/virtual/ClassA.ts': `export default class ClassA {
  public method() { return true; }
}
`,
  '/virtual/ModuleB.ts': `import ClassA from './ClassA';
var moduleB = {
  ClassA: ClassA
};
export default moduleB;
`,
  '/virtual/ModuleA.ts': `import moduleB from './ModuleB';
var moduleA = {
  moduleB: moduleB
};
export default moduleA;
`,
};
const names = Object.keys(files);
const isVirtual = (name) => Object.prototype.hasOwnProperty.call(files, name);

if (typeof ts?.createProgram !== 'function' || typeof ts.createCompilerHost !== 'function') {
  couldNotTell('this typescript package has no compiler API');
}

const options = {
  declaration: true,
  module: ts.ModuleKind.CommonJS,
  rootDir: '/virtual',
  types: [],
};

// The real host supplies the standard library; sources and output stay in memory.
const host = ts.createCompilerHost(options);
const { getSourceFile, fileExists, readFile } = host;
const output = {};
host.getSourceFile = (name, ...rest) =>
  isVirtual(name) ? ts.createSourceFile(name, files[name], rest[0]) : getSourceFile.call(host, name, ...rest);
host.fileExists = (name) => isVirtual(name) || fileExists.call(host, name);
host.readFile = (name) => (isVirtual(name) ? files[name] : readFile.call(host, name));
host.directoryExists = () => true;
host.realpath = (name) => name;
host.getCurrentDirectory = () => '/virtual';
host.writeFile = (name, text) => {
  output[name.split('/').pop()] = text;
};

const show = (d) => `TS${d.code}: ${ts.flattenDiagnosticMessageText(d.messageText, '\n')}`;

const program = ts.createProgram(names, options, host);
for (const name of names) {
  const source = program.getSourceFile(name);
  if (!source) couldNotTell(`${name} was not loaded`);
  const errors = [...program.getSyntacticDiagnostics(source), ...program.getSemanticDiagnostics(source)];
  if (errors.length) couldNotTell(`${name} does not type-check: ${errors.map(show).join('; ')}`);
}

const diagnostics = program.emit().diagnostics;
await sleep(1200);

const declaration = output['ModuleA.d.ts'];
console.log('emit diagnostics:', diagnostics.map(show));
console.log('ModuleA.d.ts:', declaration);

// Control: ModuleB does import ClassA, so its declaration file works either way.
if (!output['ModuleA.js'] || !/ClassA/.test(output['ModuleB.d.ts'] ?? '')) {
  couldNotTell(`basic emit did not work, got: ${Object.keys(output).join(', ')}`);
}

if (diagnostics.some((d) => d.code === 4023 && /ClassA/.test(show(d)))) {
  console.log('bug present: TS4023 reported for the type that is not imported');
  process.exit(1);
}

if (diagnostics.length === 0 && declaration && /["']\.\/ClassA["']/.test(declaration)) {
  console.log('bug absent: the declaration file references ./ClassA by itself');
  process.exit(0);
}

couldNotTell('neither TS4023 nor a declaration file that references ./ClassA was seen');
