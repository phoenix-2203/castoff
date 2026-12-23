import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { couldNotTell, sleep } from './probe-kit.mjs';

// Type-checks small in-memory files, resolved as if they sat next to this script.
const dir = path.dirname(fileURLToPath(import.meta.url));
const isAny = 'type IsAny<T> = 0 extends 1 & T ? true : false;';
const sources = {
  // Setup: the types resolve, are not `any`, and accept/reject plain configs.
  'setup.ts': `
    import type { Linter } from 'eslint';
    import tseslint from 'typescript-eslint';
    ${isAny}
    export const typed: IsAny<(typeof tseslint.configs.recommended)[number]> = false;
    export const good: Linter.Config[] = [{ files: ['**/*.ts'], rules: { semi: 'error' } }];
    // @ts-expect-error a number is not a config array
    export const bad: Linter.Config[] = 42;
  `,
  // defineConfig() only exists in newer ESLint 9 releases, so it has its own setup.
  'setup-define.ts': `
    import { defineConfig } from 'eslint/config';
    ${isAny}
    export const typed: IsAny<typeof defineConfig> = false;
    export default defineConfig([{ files: ['**/*.ts'], rules: { semi: 'error' } }]);
  `,
  'linter.ts': `
    import type { Linter } from 'eslint';
    import tseslint from 'typescript-eslint';
    export const configs: Linter.Config[] = [...tseslint.configs.recommended];
  `,
  'define.ts': `
    import { defineConfig } from 'eslint/config';
    import tseslint from 'typescript-eslint';
    export default defineConfig(tseslint.configs.recommended);
  `,
};
const files = new Map(
  Object.entries(sources).map(([name, text]) => [path.join(dir, `__probe-${name}`), text]),
);

if (typeof ts?.createProgram !== 'function') {
  couldNotTell('this typescript package has no createProgram API');
}

const options = {
  strict: true,
  noEmit: true,
  skipLibCheck: true,
  target: ts.ScriptTarget.ES2022,
  module: ts.ModuleKind.ESNext,
  moduleResolution: ts.ModuleResolutionKind.Bundler,
  lib: ['lib.es2022.d.ts'],
  types: [],
};
const host = ts.createCompilerHost(options);
const { fileExists, readFile, getSourceFile } = host;
host.fileExists = (name) => files.has(path.normalize(name)) || fileExists.call(host, name);
host.readFile = (name) => files.get(path.normalize(name)) ?? readFile.call(host, name);
host.getSourceFile = (name, languageVersion, ...rest) => {
  const text = files.get(path.normalize(name));
  return text === undefined
    ? getSourceFile.call(host, name, languageVersion, ...rest)
    : ts.createSourceFile(name, text, languageVersion, true);
};

const program = ts.createProgram([...files.keys()], options, host);

function check(name) {
  const file = program.getSourceFile(path.join(dir, `__probe-${name}`));
  if (!file) couldNotTell(`${name} is not part of the program`);
  const errors = [
    ...program.getSyntacticDiagnostics(file),
    ...program.getSemanticDiagnostics(file),
  ].map((d) => ({ code: d.code, text: ts.flattenDiagnosticMessageText(d.messageText, '\n') }));
  console.log(`${name}: ${errors.length} error(s)`);
  for (const { code, text } of errors) console.log(`TS${code}: ${text.slice(0, 3000)}`);
  return errors;
}

const optionErrors = program.getOptionsDiagnostics();
if (optionErrors.length > 0) {
  couldNotTell(
    'the compiler setup was rejected',
    optionErrors.map((d) => ts.flattenDiagnosticMessageText(d.messageText, '\n')).join('\n'),
  );
}
if (check('setup.ts').length > 0) {
  couldNotTell('the eslint or typescript-eslint types did not load as expected');
}
const hasDefineConfig = check('setup-define.ts').length === 0;
if (!hasDefineConfig) console.log('defineConfig() is not usable here, checking Linter.Config[] only');

const errors = [...check('linter.ts'), ...(hasDefineConfig ? check('define.ts') : [])];
await sleep(1000);

if (errors.length === 0) {
  console.log('BUG ABSENT: the recommended configs type-check as ESLint configs without a cast');
  process.exit(0);
}
// "Not assignable" as an assignment (2322), an argument (2345) or an overload (2769).
if (errors.every(({ code }) => [2322, 2345, 2769].includes(code))) {
  console.log('BUG PRESENT: the recommended configs are not assignable to the ESLint config types');
  process.exit(1);
}
couldNotTell('type-checking failed with an error other than an assignability one');
