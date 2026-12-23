import path from 'node:path';
import plugin from '@typescript-eslint/eslint-plugin';
import parser from '@typescript-eslint/parser';
import { Linter } from 'eslint';
import ts from 'typescript';
import { couldNotTell, sleep } from './probe-kit.mjs';

const RULE = '@typescript-eslint/no-base-to-string';

// Lints `code` with type information, using an in-memory file.
function lint(name, code) {
  const filename = path.join(process.cwd(), name);
  const isInput = file => path.resolve(file) === path.resolve(filename);
  const options = { target: ts.ScriptTarget.ES2022, strict: true, noEmit: true, types: [] };
  const host = ts.createCompilerHost(options, true);
  const { getSourceFile, fileExists, readFile } = host;
  host.fileExists = file => isInput(file) || fileExists.call(host, file);
  host.readFile = file => (isInput(file) ? code : readFile.call(host, file));
  host.getSourceFile = (file, languageVersion, ...rest) =>
    isInput(file)
      ? ts.createSourceFile(file, code, languageVersion, true)
      : getSourceFile.call(host, file, languageVersion, ...rest);

  const program = ts.createProgram([filename], options, host);
  const typeErrors = program.getSemanticDiagnostics(program.getSourceFile(filename));
  if (typeErrors.length > 0) {
    couldNotTell(
      `${name} does not type-check: ` +
        typeErrors.map(d => ts.flattenDiagnosticMessageText(d.messageText, ' ')).join('; '),
    );
  }

  return new Linter({ configType: 'flat' }).verify(
    code,
    [
      {
        files: ['**/*.ts'],
        languageOptions: { parser, parserOptions: { programs: [program] } },
        plugins: { '@typescript-eslint': plugin },
        rules: { [RULE]: 'error' },
      },
    ],
    { filename },
  );
}

// Setup check: the rule runs with types and reports a plain, non-recursive object.
const control = lint(
  'control.ts',
  'export function foo(v: { a: number }, s: string) {\n  console.log(`Hi ${v} ${s}`);\n}\n',
);
console.log('control messages:', control.map(m => `${m.ruleId}: ${m.message}`));
if (control.length !== 1 || control[0].ruleId !== RULE) {
  couldNotTell('the rule did not give exactly one report on the control code');
}

const recursive = `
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
  console.log(\`Hi \${v}\`);
}
`;

let messages;
let error;
try {
  messages = lint('recursive.ts', recursive);
} catch (e) {
  error = e;
}
await sleep(1000);

if (error) {
  console.log('linting the recursive type threw:', String(error).slice(0, 500));
  if (/Maximum call stack size exceeded/.test(String(error))) {
    process.exit(1);
  }
  couldNotTell('linting threw a different error', error);
}

console.log('recursive type messages:', messages.map(m => `${m.ruleId}: ${m.message}`));
// The rule may or may not report the value; anything else means it was not linted properly.
if (messages.some(m => m.fatal || m.ruleId !== RULE)) {
  couldNotTell('the recursive code was not linted properly');
}
console.log('the recursive type was linted without crashing');
process.exit(0);
