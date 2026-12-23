// Type-checks in-memory files that use typescript-eslint's shared configs as ESLint configs.
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { couldNotTell, sleep } from './probe-kit.mjs';

// The files exist only in memory, but sit in this folder so that packages resolve from here.
const pathOf = (name) => fileURLToPath(new URL(name, import.meta.url)).replaceAll('\\', '/');

const setup = pathOf('./virtual-setup.ts');
const linterConfig = pathOf('./virtual-linter-config.ts');
const defineSetup = pathOf('./virtual-define-setup.ts');
const defineConfig = pathOf('./virtual-define-config.ts');

const sources = new Map([
  // Both packages have real types (not any), and Linter.Config accepts good and rejects bad configs.
  [setup, `
    import type { Linter } from 'eslint';
    import tseslint from 'typescript-eslint';
    type IsAny<T> = 0 extends 1 & T ? true : false;
    export const a: IsAny<Linter.Config> = false;
    export const b: IsAny<(typeof tseslint.configs.recommended)[number]> = false;
    export const good: Linter.Config[] = [{ rules: { semi: 'error' } }];
    // @ts-expect-error
    export const bad: Linter.Config[] = [{ rules: 5 }];
  `],
  [linterConfig, `
    import type { Linter } from 'eslint';
    import tseslint from 'typescript-eslint';
    export const configs: Linter.Config[] = [...tseslint.configs.recommended];
  `],
  // Older ESLint releases have no defineConfig().
  [defineSetup, `
    import { defineConfig } from 'eslint/config';
    export const good = defineConfig({ rules: { semi: 'error' } });
    // @ts-expect-error
    export const bad = defineConfig({ rules: 5 });
  `],
  [defineConfig, `
    import { defineConfig } from 'eslint/config';
    import tseslint from 'typescript-eslint';
    export const configs = defineConfig(tseslint.configs.recommended);
  `],
]);

const options = {
  strict: true,
  noEmit: true,
  skipLibCheck: true,
  esModuleInterop: true,
  target: ts.ScriptTarget.ES2022,
  module: ts.ModuleKind.ESNext,
  moduleResolution: ts.ModuleResolutionKind.Bundler,
  types: [],
};

const host = ts.createCompilerHost(options);
const { fileExists, readFile, getSourceFile } = host;
host.fileExists = (file) => sources.has(file) || fileExists.call(host, file);
host.readFile = (file) => sources.get(file) ?? readFile.call(host, file);
host.getSourceFile = (file, languageVersion, ...rest) =>
  sources.has(file)
    ? ts.createSourceFile(file, sources.get(file), languageVersion, true)
    : getSourceFile.call(host, file, languageVersion, ...rest);

const program = ts.createProgram([...sources.keys()], options, host);

function check(file) {
  const sourceFile = program.getSourceFile(file);
  if (!sourceFile) couldNotTell(`TypeScript did not load ${file}`);
  return program.getSemanticDiagnostics(sourceFile).map((diagnostic) => ({
    code: diagnostic.code,
    text: `TS${diagnostic.code}: ${ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n')}`,
  }));
}

const textOf = (errors) => errors.map((error) => error.text).join('\n');

const setupErrors = check(setup);
if (setupErrors.length > 0) couldNotTell('the types did not load as expected', textOf(setupErrors));

const errors = check(linterConfig);

const defineSetupErrors = check(defineSetup);
if (defineSetupErrors.length === 0) {
  errors.push(...check(defineConfig));
} else {
  console.log(`defineConfig() is not usable here, so only Linter.Config[] is checked:\n${textOf(defineSetupErrors)}`);
}

await sleep(1000);

if (errors.length === 0) {
  console.log('BUG ABSENT: the shared configs are assignable to the ESLint config types.');
  process.exit(0);
}

console.log(textOf(errors));

// "Not assignable" (TS2322, TS2345) or "No overload matches" (TS2769).
if (errors.every(({ code }) => [2322, 2345, 2769].includes(code))) {
  console.log('BUG PRESENT: the shared configs are not assignable to the ESLint config types.');
  process.exit(1);
}
couldNotTell('type checking failed for another reason');
