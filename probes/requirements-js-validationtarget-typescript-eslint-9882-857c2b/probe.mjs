import path from 'node:path';
import plugin from '@typescript-eslint/eslint-plugin';
import parser from '@typescript-eslint/parser';
import { Linter } from 'eslint';
import ts from 'typescript';
import { couldNotTell, sleep } from './probe-kit.mjs';

const RULE = '@typescript-eslint/only-throw-error';

const code = `
export class Testcase {
  public orThrow<U extends Error>(errorSupplier: () => U) {
    const someError = errorSupplier();
    throw someError; // GENERIC
  }
}
export function throwPlainError(plainError: Error) {
  throw plainError; // PLAIN
}
export function throwNumber(someNumber: number) {
  throw someNumber; // NUMBER
}
`;
const lineOf = (marker) => code.split('\n').findIndex((line) => line.includes(`// ${marker}`)) + 1;

if (!plugin.rules?.['only-throw-error']) couldNotTell('the plugin has no only-throw-error rule');

// A type-checked program whose only source file lives in memory.
const filename = path.resolve('virtual.ts');
const options = {
  strict: true,
  noEmit: true,
  target: ts.ScriptTarget.ES2022,
  module: ts.ModuleKind.ESNext,
  types: [],
};
const host = ts.createCompilerHost(options, true);
const isVirtual = (name) => path.resolve(name) === filename;
const { getSourceFile, fileExists, readFile } = host;
host.fileExists = (name) => isVirtual(name) || fileExists.call(host, name);
host.readFile = (name) => (isVirtual(name) ? code : readFile.call(host, name));
host.getSourceFile = (name, languageVersion, ...rest) =>
  isVirtual(name)
    ? ts.createSourceFile(name, code, languageVersion, true)
    : getSourceFile.call(host, name, languageVersion, ...rest);

const program = ts.createProgram([filename], options, host);
const sourceFile = program.getSourceFile(filename);
if (!sourceFile) couldNotTell('TypeScript did not load the in-memory file');
const typeErrors = [
  ...program.getGlobalDiagnostics(),
  ...program.getSyntacticDiagnostics(sourceFile),
  ...program.getSemanticDiagnostics(sourceFile),
].map((d) => ts.flattenDiagnosticMessageText(d.messageText, '\n'));
if (typeErrors.length > 0) couldNotTell('the sample code does not type-check', typeErrors);

const messages = new Linter({ configType: 'flat' }).verify(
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
await sleep(1500);

console.log('Lint messages:', messages.map(({ ruleId, line, message }) => ({ ruleId, line, message })));

const unexpected = messages.filter((m) => m.ruleId !== RULE);
if (unexpected.length > 0) couldNotTell('ESLint reported something other than the rule', unexpected);

const isReported = (marker) => messages.some((m) => m.line === lineOf(marker));
if (!isReported('NUMBER')) couldNotTell('the rule did not report a thrown number, so it is not working');
if (isReported('PLAIN')) couldNotTell('the rule reported a plain Error, so type information is not working');

if (isReported('GENERIC')) {
  console.log('BUG PRESENT: throwing a value of type `U extends Error` was reported');
  process.exit(1);
}
console.log('BUG ABSENT: throwing a value of type `U extends Error` was not reported');
process.exit(0);
