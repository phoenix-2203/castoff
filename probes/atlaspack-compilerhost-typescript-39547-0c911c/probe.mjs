import ts from "typescript";
import { couldNotTell, sleep } from "./probe-kit.mjs";

// In-memory monorepo. /repo/node_modules/b is a symlink to /repo/packages/b,
// whose "types" and "main" files have not been built yet.
const entry = "/repo/packages/a/src/index.ts";
const dependency = "/repo/packages/b/index.ts";
const files = new Map([
  [entry, `import { B } from "b";\nexport default function () {\n  return new B();\n}\n`],
  [dependency, `export class B {}\n`],
  [
    "/repo/packages/b/package.json",
    JSON.stringify({ name: "b", version: "0.0.0", types: "dist/index.d.ts", main: "dist/index.js" }),
  ],
]);
const real = (path) => path.replace(/^\/repo\/node_modules\/b(?=\/|$)/, "/repo/packages/b");

function emitDeclarations(outputOptions) {
  const options = {
    target: ts.ScriptTarget.ES2015,
    module: ts.ModuleKind.AMD,
    moduleResolution: ts.ModuleResolutionKind.NodeJs,
    declaration: true,
    emitDeclarationOnly: true,
    types: [],
    ...outputOptions,
  };
  const base = ts.createCompilerHost(options); // still serves the default lib files
  const host = {
    ...base,
    getCurrentDirectory: () => "/repo/packages/a",
    directoryExists: undefined, // optional: without it the compiler only asks fileExists
    getDirectories: () => [],
    realpath: real,
    fileExists: (path) => files.has(real(path)) || base.fileExists(path),
    readFile: (path) => files.get(real(path)) ?? base.readFile(path),
    getSourceFile: (path, languageVersion, ...rest) =>
      files.has(real(path))
        ? ts.createSourceFile(path, files.get(real(path)), languageVersion)
        : base.getSourceFile(path, languageVersion, ...rest),
  };
  const program = ts.createProgram([entry], options, host);
  if (!program.getSourceFile(dependency)) {
    couldNotTell(`import "b" did not resolve to ${dependency}`);
  }
  const outputs = [];
  program.emit(undefined, (path, text) => {
    if (path.endsWith(".d.ts")) outputs.push(text);
  });
  return outputs.join("\n");
}

const specifierOf = (text) => /import\s*\{\s*B\s*\}\s*from\s*["']([^"']+)["']/.exec(text)?.[1];

// Setup check: without outFile the specifier is kept, in every version.
const separate = emitDeclarations({ outDir: "/repo/packages/a/dist" });
console.log(`Without outFile:\n${separate}`);
if (specifierOf(separate) !== "b" || !/\(\): B;/.test(separate)) {
  couldNotTell("the declaration emitted without outFile is not the expected one");
}

const bundled = emitDeclarations({ outFile: "/repo/packages/a/dist/index.js" });
await sleep(1200);
console.log(`With outFile:\n${bundled}`);
if (!/declare module "index"/.test(bundled) || !/\(\): B;/.test(bundled)) {
  couldNotTell("the declaration emitted with outFile is not the expected bundle");
}

const specifier = specifierOf(bundled);
if (specifier === "b") {
  console.log('Bug absent: the original specifier "b" was kept.');
  process.exit(0);
}
if (specifier === "../../b/index") {
  console.log(`Bug present: "b" was rewritten to "${specifier}".`);
  process.exit(1);
}
couldNotTell(`unexpected module specifier: ${specifier}`);
