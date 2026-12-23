import path from 'node:path';
import plugin from '@typescript-eslint/eslint-plugin';
import parser from '@typescript-eslint/parser';
import { Linter } from 'eslint';
import ts from 'typescript';
import { couldNotTell, sleep } from './probe-kit.mjs';

const RULE = '@typescript-eslint/no-base-to-string';
const cwd = process.cwd();
const controlFile = path.join(cwd, 'control-input.ts');
const recursiveFile = path.join(cwd, 'recursive-input.ts');

// A plain object in a template literal, which the rule must always report.
const plainObject = 'const plain = { a: 1 };\nexport const text = `${plain}`;\n';

const sources = new Map([
  [controlFile, plainObject],
  [
    recursiveFile,
    `export type Value =
  | undefined
  | boolean
  | number
  | string
  | Date
  | Uint8Array
  | Value[]
  | Struct;
export type Struct = { [key: string]: Value };
export function foo(v: Value) {
  return \`Hi \${v}\`;
}
${plainObject}`,
  ],
]);

// The type-aware rule needs a TypeScript program. The two inputs exist only in memory.
const options = {
  strict: true,
  noEmit: true,
  skipLibCheck: true,
  types: [],
  target: ts.ScriptTarget.ES2022,
  module: ts.ModuleKind.ESNext,
};
const host = ts.createCompilerHost(options, true);
const inMemory = (name) => sources.get(path.normalize(name));
const { getSourceFile, fileExists, readFile } = host;
host.getSourceFile = (name, languageVersion, ...rest) =>
  inMemory(name) === undefined
    ? getSourceFile.call(host, name, languageVersion, ...rest)
    : ts.createSourceFile(name, inMemory(name), languageVersion, true);
host.fileExists = (name) => inMemory(name) !== undefined || fileExists.call(host, name);
host.readFile = (name) => inMemory(name) ?? readFile.call(host, name);
const program = ts.createProgram([...sources.keys()], options, host);

for (const file of sources.keys()) {
  const sourceFile = program.getSourceFile(file);
  if (!sourceFile) couldNotTell(`TypeScript did not load ${file}`);
  const [problem] = [
    ...program.getSyntacticDiagnostics(sourceFile),
    ...program.getSemanticDiagnostics(sourceFile),
  ];
  if (problem) {
    couldNotTell(`${file}: ${ts.flattenDiagnosticMessageText(problem.messageText, '\n')}`);
  }
}

const linter = new Linter({ cwd, configType: 'flat' });
const lint = (filename) =>
  linter.verify(
    sources.get(filename),
    [
      {
        files: ['**/*.ts'],
        languageOptions: {
          parser,
          parserOptions: { programs: [program], tsconfigRootDir: cwd },
        },
        plugins: { '@typescript-eslint': plugin },
        rules: { [RULE]: 'error' },
      },
    ],
    { filename },
  );
const reportsPlainObject = (messages) =>
  !messages.some((m) => m.fatal) &&
  messages.some((m) => m.ruleId === RULE && m.message.includes('plain'));

// Setup check: the rule runs with type information on a type that is not recursive.
const control = lint(controlFile);
console.log('control messages:', control);
if (!reportsPlainObject(control)) couldNotTell('the rule did not report the control input');

// The crash is the bug itself, so it is caught here to be told apart from other errors.
let messages;
let error;
try {
  messages = lint(recursiveFile);
} catch (caught) {
  error = caught;
}
await sleep(1500);

if (error) {
  const text = `${error?.ruleId} ${error?.message}`;
  if (
    error instanceof RangeError &&
    text.includes('Maximum call stack size exceeded') &&
    text.includes('no-base-to-string')
  ) {
    console.log('BUG PRESENT: the rule crashed on the recursive type:', error.message);
    process.exit(1);
  }
  couldNotTell('linting the recursive type failed in another way', error);
}

console.log('recursive type messages:', messages);
if (!reportsPlainObject(messages)) {
  couldNotTell('the rule did not finish linting the file with the recursive type');
}
console.log('BUG ABSENT: the rule finished linting the file with the recursive type');
process.exit(0);
