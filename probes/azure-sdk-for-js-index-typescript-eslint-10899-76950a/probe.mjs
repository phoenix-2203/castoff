// Type-checks small in-memory TypeScript files that hand typescript-eslint's
// configs to ESLint's own config types.
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { couldNotTell, sleep } from './probe-kit.mjs';

const dir = dirname(fileURLToPath(import.meta.url));
const sources = {
  // Setup: both packages' types resolve, are not `any`, and ESLint accepts a plain config.
  control: `
    import type { Linter } from 'eslint';
    import tseslint from 'typescript-eslint';
    type IsAny<T> = 0 extends 1 & T ? true : false;
    export const notAny: IsAny<(typeof tseslint.configs.recommended)[number]> = false;
    export const plain: Linter.Config[] = [{ files: ['**/*.ts'], rules: { semi: 'error' } }];`,
  // Setup: ESLint's type rejects a config that is really wrong.
  negative: `
    import type { Linter } from 'eslint';
    export const wrong: Linter.Config[] = [{ files: 5 }];`,
  // Setup: defineConfig() exists only in newer ESLint versions.
  defineControl: `
    import { defineConfig } from 'eslint/config';
    export default defineConfig([{ files: ['**/*.ts'], rules: { semi: 'error' } }]);`,
  // The bug.
  linterConfig: `
    import type { Linter } from 'eslint';
    import tseslint from 'typescript-eslint';
    export const configs: Linter.Config[] = tseslint.configs.recommended;`,
  defineConfig: `
    import { defineConfig } from 'eslint/config';
    import tseslint from 'typescript-eslint';
    export default defineConfig(tseslint.configs.recommended);`,
};

const pathOf = (name) => `${dir}/probe-virtual-${name}.ts`;
const virtual = new Map(Object.entries(sources).map(([name, text]) => [pathOf(name), text]));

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
host.fileExists = (path) => virtual.has(path) || fileExists.call(host, path);
host.readFile = (path) => virtual.get(path) ?? readFile.call(host, path);
host.getSourceFile = (path, languageVersion, ...rest) =>
  virtual.has(path)
    ? ts.createSourceFile(path, virtual.get(path), languageVersion, true)
    : getSourceFile.call(host, path, languageVersion, ...rest);

const program = ts.createProgram([...virtual.keys()], options, host);
const errorsIn = (name) => {
  const file = program.getSourceFile(pathOf(name));
  if (!file) couldNotTell(`TypeScript did not load the ${name} file`);
  return [...program.getSyntacticDiagnostics(file), ...program.getSemanticDiagnostics(file)].map(
    (d) => `TS${d.code}: ${ts.flattenDiagnosticMessageText(d.messageText, '\n')}`,
  );
};

const controlErrors = errorsIn('control');
if (controlErrors.length > 0) couldNotTell('the control file does not type-check', controlErrors.join('\n'));
if (!errorsIn('negative').some((e) => e.startsWith('TS2322'))) {
  couldNotTell("ESLint's config type accepts a config that is wrong");
}
const hasDefineConfig = errorsIn('defineControl').length === 0;
console.log(`defineConfig() available: ${hasDefineConfig}`);

const checks = hasDefineConfig ? ['linterConfig', 'defineConfig'] : ['linterConfig'];
const results = checks.map((name) => ({ name, errors: errorsIn(name) }));
await sleep(1000);

for (const { name, errors } of results) {
  console.log(`${name}: ${errors.length === 0 ? 'type-checks' : errors.join('\n')}`);
}
if (results.some(({ errors }) => errors.length > 0)) {
  console.log("BUG PRESENT: typescript-eslint's configs are not assignable to ESLint's config types");
  process.exit(1);
}
console.log("BUG ABSENT: typescript-eslint's configs type-check with ESLint's config types");
process.exit(0);
