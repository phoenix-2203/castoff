// Are type-only imports/exports still elided after a custom transformer
// updates their declarations with factory.update{Import,Export}Declaration?
import ts from 'typescript';
import { couldNotTell, sleep } from './probe-kit.mjs';

const files = {
  '/a.ts': 'export type A = string;\n',
  '/index.ts': 'import { A } from "./a";\nexport { A } from "./a";\n',
};
const options = {
  target: ts.ScriptTarget.ESNext,
  module: ts.ModuleKind.ESNext,
  noLib: true,
  types: [],
};
const host = {
  fileExists: (name) => name in files,
  readFile: (name) => files[name],
  getSourceFile: (name, languageVersion) =>
    name in files ? ts.createSourceFile(name, files[name], languageVersion) : undefined,
  getDefaultLibFileName: () => '/lib.d.ts',
  getCurrentDirectory: () => '/',
  getCanonicalFileName: (name) => name,
  useCaseSensitiveFileNames: () => true,
  getNewLine: () => '\n',
  writeFile: () => {},
};

function emitIndex(transformers) {
  const program = ts.createProgram(['/index.ts'], options, host);
  let js;
  program.emit(
    program.getSourceFile('/index.ts'),
    (name, text) => {
      if (name === '/index.js') js = text;
    },
    undefined,
    false,
    transformers,
  );
  return js;
}

// Before 4.8 (which added canHaveDecorators) the update functions took a
// separate `decorators` argument ahead of `modifiers`.
const leading = (node) =>
  typeof ts.canHaveDecorators === 'function' ? [node.modifiers] : [node.decorators, node.modifiers];

const updated = { imports: 0, exports: 0 };
function transformer(ctx) {
  const { factory } = ctx;
  if (!factory) couldNotTell('this version has no context.factory');
  const visitor = (node) => {
    if (ts.isImportDeclaration(node)) {
      const result = factory.updateImportDeclaration(
        node,
        ...leading(node),
        node.importClause,
        factory.createStringLiteral(node.moduleSpecifier.text),
        node.attributes ?? node.assertClause,
      );
      if (result !== node) updated.imports++;
      return result;
    }
    if (ts.isExportDeclaration(node) && node.moduleSpecifier) {
      const result = factory.updateExportDeclaration(
        node,
        ...leading(node),
        node.isTypeOnly,
        node.exportClause,
        factory.createStringLiteral(node.moduleSpecifier.text),
        node.attributes ?? node.assertClause,
      );
      if (result !== node) updated.exports++;
      return result;
    }
    return node;
  };
  return (sourceFile) => ts.visitEachChild(sourceFile, visitor, ctx);
}

const onlyEmptyExport = (js) => /^\s*export\s*\{\s*\};?\s*$/.test(js);

// Setup check: without the transformer both declarations are elided.
const baseline = emitIndex(undefined);
console.log('without transformer:', JSON.stringify(baseline));
if (baseline === undefined || !onlyEmptyExport(baseline)) {
  couldNotTell('type-only declarations are not elided even without the transformer');
}

const output = emitIndex({ before: [transformer] });
await sleep(1200);

console.log('with transformer:', JSON.stringify(output), 'updated:', JSON.stringify(updated));
if (output === undefined || updated.imports !== 1 || updated.exports !== 1) {
  couldNotTell('the transformer did not update both declarations');
}
if (onlyEmptyExport(output)) {
  console.log('bug absent: type-only import and export were elided');
  process.exit(0);
}
if (/\b(?:import|export)\s*\{\s*A\s*\}\s*from\s*["']\.\/a["']/.test(output)) {
  console.log('bug present: a type-only import or export was kept in the JS');
  process.exit(1);
}
couldNotTell('unexpected output with the transformer');
