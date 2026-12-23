import ts from 'typescript';
import { couldNotTell, sleep } from './probe-kit.mjs';

// The cursor sits right after the text typed in `foo`.
const source = (typed) => `export class K {
  #value = 1;
  foo() {
    ${typed}
  }
}
`;
const files = { '/dot.ts': source('this.'), '/hash.ts': source('this.#') };

if (typeof ts?.createLanguageService !== 'function') {
  couldNotTell('typescript has no createLanguageService');
}

const service = ts.createLanguageService({
  getCompilationSettings: () => ({ target: ts.ScriptTarget.ESNext, noLib: true, types: [] }),
  getScriptFileNames: () => Object.keys(files),
  getScriptVersion: () => '1',
  getScriptSnapshot: (name) =>
    name in files ? ts.ScriptSnapshot.fromString(files[name]) : undefined,
  getCurrentDirectory: () => '/',
  getDefaultLibFileName: () => '/lib.d.ts',
  fileExists: (name) => name in files,
  readFile: (name) => files[name],
});

function complete(file, typed, triggerCharacter) {
  const position = files[file].indexOf(typed) + typed.length;
  const result = service.getCompletionsAtPosition(file, position, { triggerCharacter });
  return result?.entries.map((entry) => entry.name);
}

// Setup check: the long-supported `.` trigger lists the members of the class.
const dotNames = complete('/dot.ts', 'this.', '.');
console.log('Completions for trigger ".":', dotNames);
if (!dotNames?.includes('foo')) {
  couldNotTell('completions do not work even for the "." trigger');
}

let hashNames;
let failure;
try {
  hashNames = complete('/hash.ts', 'this.#', '#');
} catch (error) {
  // An unknown trigger character is rejected with an "Illegal value" failure.
  failure = error;
}
await sleep(1500);

if (failure) {
  console.log('Trigger "#" threw:', failure.message);
  if (/illegal value/i.test(failure.message) && failure.message.includes('#')) {
    console.log('BUG PRESENT: "#" is not accepted as a trigger character');
    process.exit(1);
  }
  couldNotTell('the "#" request failed for another reason', failure);
}

console.log('Completions for trigger "#":', hashNames);
if (hashNames === undefined) {
  console.log('BUG PRESENT: the "#" trigger gives no completions');
  process.exit(1);
}
if (hashNames.includes('#value')) {
  console.log('BUG ABSENT: the "#" trigger lists the private field');
  process.exit(0);
}
couldNotTell('the "#" trigger gave completions, but without the private field');
