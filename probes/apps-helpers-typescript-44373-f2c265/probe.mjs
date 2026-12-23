import ts from "typescript";
import { couldNotTell, sleep } from "./probe-kit.mjs";

const NOT_CALLABLE = 2349; // "This expression is not callable."

const types = `
export {};
interface Fizz { id: number; fizz: string; }
interface Buzz { id: number; buzz: string; }
`;

const files = {
  // Same calls on a plain array of the union: must always compile.
  "/probe/valid.ts": `${types}
declare const items: (Fizz | Buzz)[];
const found: Fizz | Buzz | undefined = items.find(item => item.id < 5);
const kept: (Fizz | Buzz)[] = items.filter(item => item.id < 5);
const all: boolean = items.every(item => item.id < 5);
`,
  // Really not callable: must always be reported.
  "/probe/invalid.ts": `${types}
declare const notAFunction: Fizz;
notAFunction();
`,
  // The bug: the same calls on a union of array types.
  "/probe/union.ts": `${types}
declare const items: Fizz[] | Buzz[];
const found: Fizz | Buzz | undefined = items.find(item => item.id < 5);
const kept: (Fizz | Buzz)[] = items.filter(item => item.id < 5);
const all: boolean = items.every(item => item.id < 5);
`,
};

if (typeof ts?.createProgram !== "function" || typeof ts.createCompilerHost !== "function") {
  couldNotTell("the typescript compiler API is not available");
}

const options = {
  strict: true,
  noEmit: true,
  target: ts.ScriptTarget.ES2020,
  lib: ["lib.es2020.d.ts"],
  types: [],
};

// Serve the sources from memory; the standard library comes from the package.
const host = ts.createCompilerHost(options);
const { getSourceFile, fileExists, readFile } = host;
host.fileExists = (name) => name in files || fileExists.call(host, name);
host.readFile = (name) => files[name] ?? readFile.call(host, name);
host.getSourceFile = (name, languageVersion, ...rest) =>
  name in files
    ? ts.createSourceFile(name, files[name], languageVersion, true)
    : getSourceFile.call(host, name, languageVersion, ...rest);

const program = ts.createProgram(Object.keys(files), options, host);

function check(name) {
  const source = program.getSourceFile(name);
  if (!source) couldNotTell(`${name} was not loaded`);
  const found = [...program.getSyntacticDiagnostics(source), ...program.getSemanticDiagnostics(source)];
  console.log(`${name}: ${found.length} error(s)`);
  for (const d of found) {
    console.log(`  TS${d.code}: ${ts.flattenDiagnosticMessageText(d.messageText, "\n")}`);
  }
  return found.map((d) => d.code);
}

if (check("/probe/valid.ts").length > 0) {
  couldNotTell("valid calls on a plain array do not compile");
}
if (!check("/probe/invalid.ts").includes(NOT_CALLABLE)) {
  couldNotTell("a call that is not callable was not reported");
}

const codes = check("/probe/union.ts");
await sleep(1000);

if (codes.includes(NOT_CALLABLE)) {
  console.log("Bug present: find/filter/every on Fizz[] | Buzz[] is not callable");
  process.exit(1);
}
if (codes.length === 0) {
  console.log("Bug absent: find/filter/every on Fizz[] | Buzz[] compile with the union element type");
  process.exit(0);
}
couldNotTell("the union calls failed with a different error");
