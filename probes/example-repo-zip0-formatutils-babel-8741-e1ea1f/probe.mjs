import { runInNewContext } from "node:vm";
import * as babelModule from "@babel/core";
import * as pluginModule from "@babel/plugin-transform-typescript";
import { couldNotTell, sleep } from "./probe-kit.mjs";

// Both packages may be CommonJS or ES modules, depending on the version.
const transformSync = babelModule.transformSync ?? babelModule.default?.transformSync;
const plugin = pluginModule.default?.default ?? pluginModule.default;

const compile = (source) =>
  transformSync(source, {
    plugins: [plugin],
    babelrc: false,
    configFile: false,
    sourceType: "script",
  }).code;

// Runs compiled code in a context of its own, which holds only report().
// The code ends with the report() call, so the result is the value it passes.
const run = (code) => runInNewContext(code, { report: (value) => value });

const body = "enum Direction { Left, Right }\nreport(Direction.Right);";

// Setup: the same enum without `const` must compile and evaluate to 1.
const plainValue = run(compile(body));
console.log("plain enum: Direction.Right =", plainValue);
if (plainValue !== 1) couldNotTell("a plain enum does not work");

let code;
let compileError;
try {
  code = compile(`const ${body}`);
} catch (error) {
  compileError = error;
}
await sleep(1000);

if (compileError) {
  console.log("const enum: compile error:", compileError.message);
  if (/const\b.*\benums?\b.*not supported/i.test(compileError.message)) process.exit(1);
  couldNotTell("const enum failed to compile for another reason", compileError);
}

console.log(`const enum: compiled to:\n${code}`);
const constValue = run(code);
console.log("const enum: Direction.Right =", constValue);
if (constValue === 1) process.exit(0);
couldNotTell("const enum compiled, but Direction.Right is not 1");
