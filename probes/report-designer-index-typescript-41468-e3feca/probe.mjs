// Does `if (import.meta.foo) { import.meta.foo(); }` narrow the optional property?
import ts from 'typescript';
import { couldNotTell, sleep } from './probe-kit.mjs';

const files = {
  '/probe/env.d.ts': 'interface ImportMeta { readonly foo?: () => void; }',
  // Control: the same check on an ordinary object must compile.
  '/probe/plain.ts': 'export {};\ndeclare const plain: ImportMeta;\nif (plain.foo) {\n  plain.foo();\n}\n',
  // Control: without a check, the call must be reported as TS2722.
  '/probe/unchecked.ts': 'export {};\nimport.meta.foo();\n',
  // The bug.
  '/probe/checked.ts': 'export {};\nif (import.meta.foo) {\n  import.meta.foo();\n}\n',
};

const options = {
  strict: true,
  noEmit: true,
  target: ts.ScriptTarget.ES2020,
  module: ts.ModuleKind.ESNext,
  types: [],
};

// Serve the files above from memory, and everything else (the standard library) from disk.
const host = ts.createCompilerHost(options);
const { getSourceFile, fileExists, readFile } = host;
host.fileExists = (name) => name in files || fileExists.call(host, name);
host.readFile = (name) => files[name] ?? readFile.call(host, name);
host.getSourceFile = (name, languageVersion, ...rest) =>
  name in files
    ? ts.createSourceFile(name, files[name], languageVersion, true)
    : getSourceFile.call(host, name, languageVersion, ...rest);

const program = ts.createProgram(Object.keys(files), options, host);
const diagnostics = ts.getPreEmitDiagnostics(program).map((d) => ({
  file: d.file?.fileName,
  code: d.code,
  text: ts.flattenDiagnosticMessageText(d.messageText, '\n'),
}));

await sleep(1000);

for (const d of diagnostics) console.log(`${d.file ?? '(global)'}: TS${d.code} ${d.text}`);

const unchecked = diagnostics.filter((d) => d.file === '/probe/unchecked.ts');
const checked = diagnostics.filter((d) => d.file === '/probe/checked.ts');

if (diagnostics.length !== unchecked.length + checked.length) {
  couldNotTell('errors outside the import.meta files, so the setup is broken');
}
if (unchecked.length !== 1 || unchecked[0].code !== 2722) {
  couldNotTell('the unchecked import.meta.foo() call was not reported as TS2722');
}

if (checked.length === 0) {
  console.log('BUG ABSENT: the checked import.meta.foo() call compiles');
  process.exit(0);
}
if (checked.every((d) => d.code === 2722)) {
  console.log('BUG PRESENT: the checked import.meta.foo() call is still reported as TS2722');
  process.exit(1);
}
couldNotTell('the checked import.meta.foo() call gave an unexpected error');
