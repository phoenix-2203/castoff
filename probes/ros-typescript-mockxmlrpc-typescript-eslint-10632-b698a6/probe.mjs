import path from 'node:path';
import plugin from '@typescript-eslint/eslint-plugin';
import parser from '@typescript-eslint/parser';
import { Linter } from 'eslint';
import ts from 'typescript';
import { couldNotTell, sleep } from './probe-kit.mjs';

const RULE = '@typescript-eslint/no-base-to-string';
const file = path.join(process.cwd(), 'sample.ts');

// Type-check `code` as an in-memory file, so nothing is written to disk.
function createProgram(code) {
  const options = {
    strictNullChecks: true,
    target: ts.ScriptTarget.ES2022,
    lib: ['lib.es2022.d.ts'],
    types: [],
    skipLibCheck: true,
    noEmit: true,
  };
  const host = ts.createCompilerHost(options, true);
  const { getSourceFile, fileExists, readFile } = host;
  const isSample = name => path.basename(name) === 'sample.ts';
  host.getSourceFile = (name, ...rest) =>
    isSample(name)
      ? ts.createSourceFile(name, code, rest[0], true)
      : getSourceFile.call(host, name, ...rest);
  host.fileExists = name => isSample(name) || fileExists.call(host, name);
  host.readFile = name => (isSample(name) ? code : readFile.call(host, name));

  const program = ts.createProgram([file], options, host);
  const errors = program.getSemanticDiagnostics(program.getSourceFile(file));
  if (errors.length > 0) {
    couldNotTell(
      `sample does not type-check: ${ts.flattenDiagnosticMessageText(errors[0].messageText, '\n')}`,
    );
  }
  return program;
}

function lint(code, program) {
  const linter = new Linter({ configType: 'flat', cwd: process.cwd() });
  return linter.verify(
    code,
    [
      {
        files: ['**/*.ts'],
        plugins: { '@typescript-eslint': plugin },
        languageOptions: { parser, parserOptions: { programs: [program] } },
        rules: { [RULE]: 'error' },
      },
    ],
    { filename: file },
  );
}

// Setup check: the rule runs with type information and reports a plain object.
const controlCode = 'export const text = `Hi ${{}}`;\n';
const control = lint(controlCode, createProgram(controlCode));
console.log('control messages:', control.map(m => `${m.ruleId}: ${m.message}`));
if (control.length !== 1 || control[0].ruleId !== RULE) {
  couldNotTell('the rule did not report the plain-object control');
}

// The recursive type from the bug report.
const code = `
export type Value =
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
`;
const program = createProgram(code);

let messages;
let error;
try {
  messages = lint(code, program);
} catch (e) {
  error = e; // ESLint rethrows a crash inside a rule; it is judged below.
}
await sleep(1500);

if (error) {
  console.log('linting threw:', error.name, String(error.message).slice(0, 400));
  if (
    error instanceof RangeError &&
    /Maximum call stack size exceeded/.test(error.message)
  ) {
    console.log('bug present: the rule overflowed the stack on a recursive type');
    process.exit(1);
  }
  couldNotTell('linting failed with an unrelated error', error);
}

console.log('messages:', messages.map(m => `${m.ruleId}: ${m.message}`));
// Whether the rule reports the value is not at issue, but anything not coming
// from the rule (such as a parse error) means that it did not really run.
if (messages.some(m => m.fatal || m.ruleId !== RULE)) {
  couldNotTell('the recursive sample was not linted properly');
}
console.log('bug absent: linting the recursive type finished without a crash');
process.exit(0);
