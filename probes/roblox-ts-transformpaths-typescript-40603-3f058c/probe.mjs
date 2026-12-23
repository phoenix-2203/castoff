import ts from 'typescript';
import { couldNotTell, sleep } from './probe-kit.mjs';

if (typeof ts?.createProgram !== 'function' || typeof ts.factory?.updateImportDeclaration !== 'function') {
  couldNotTell('this typescript has no createProgram / node factory API');
}

const files = {
  '/a.ts': `export type A = string;\n`,
  '/index.ts': `import { A } from './a'\nexport { A } from './a'\n`,
};

// Type-checks the in-memory files and returns the JavaScript emitted for index.ts.
function emitIndex(before) {
  const options = { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.ESNext, noLib: true, types: [] };
  const output = {};
  const host = {
    fileExists: (name) => name in files,
    readFile: (name) => files[name],
    getSourceFile: (name, target) =>
      name in files ? ts.createSourceFile(name, files[name], target) : undefined,
    getDefaultLibFileName: () => '/lib.d.ts',
    getCurrentDirectory: () => '/',
    getCanonicalFileName: (name) => name,
    useCaseSensitiveFileNames: () => true,
    getNewLine: () => '\n',
    writeFile: (name, text) => { output[name] = text; },
  };
  ts.createProgram(['/index.ts'], options, host).emit(undefined, undefined, undefined, false, { before });
  return output['/index.js'];
}

// The update functions lost their `decorators` parameter in the same release that added canHaveDecorators.
const leading = (node) =>
  typeof ts.canHaveDecorators === 'function' ? [node.modifiers] : [node.decorators, node.modifiers];

const updates = [];
const transformer = (ctx) => (sourceFile) => ts.visitEachChild(sourceFile, (node) => {
  const isImport = ts.isImportDeclaration(node);
  if (!isImport && !ts.isExportDeclaration(node)) return node;
  const specifier = ctx.factory.createStringLiteral(node.moduleSpecifier.text);
  const attributes = node.attributes ?? node.assertClause;
  const updated = isImport
    ? ctx.factory.updateImportDeclaration(node, ...leading(node), node.importClause, specifier, attributes)
    : ctx.factory.updateExportDeclaration(
        node, ...leading(node), node.isTypeOnly, node.exportClause, specifier, attributes);
  updates.push(
    updated !== node &&
    updated.moduleSpecifier === specifier &&
    updated.importClause === node.importClause &&
    updated.exportClause === node.exportClause,
  );
  return updated;
}, ctx);

const isElided = (js) => js?.replace(/\s+/g, '') === 'export{};';

const plain = emitIndex([]);
console.log('without transformer:', JSON.stringify(plain));
if (!isElided(plain)) couldNotTell('type-only import/export was not elided even without a transformer');

const transformed = emitIndex([transformer]);
await sleep(1200);
console.log('with transformer:', JSON.stringify(transformed));

if (updates.length !== 2 || !updates.every(Boolean)) {
  couldNotTell('the transformer did not update both declarations as intended');
}
if (isElided(transformed)) {
  console.log('bug absent: type-only import/export elided');
  process.exit(0);
}
if (/\b(import|export)\s*\{\s*A\s*\}\s*from\s*["']\.\/a["']/.test(transformed ?? '')) {
  console.log('bug present: type-only import/export kept in the JavaScript');
  process.exit(1);
}
couldNotTell('unexpected output with the transformer');
