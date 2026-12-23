// Type checks a small in-memory test file that uses vitest's globals, first on
// its own (control) and then with `import '@testing-library/jest-dom'` added.
// Bug: the import drags in @types/jest, whose globals clash with vitest's.
import { fileURLToPath } from 'node:url'
import ts from 'typescript'
import { couldNotTell, sleep } from './probe-kit.mjs'

const testFile = fileURLToPath(new URL('./virtual-app.test.ts', import.meta.url))
const options = {
  target: ts.ScriptTarget.ESNext,
  module: ts.ModuleKind.ESNext,
  moduleResolution: ts.ModuleResolutionKind.Bundler ?? ts.ModuleResolutionKind.NodeJs,
  strict: true,
  noEmit: true,
  skipLibCheck: false, // the clash is reported inside .d.ts files
  types: [], // only what the test file itself pulls in
}
const plainHost = ts.createCompilerHost(options)

// Early vitest releases called this entry "vitest/global".
const findGlobals = name =>
  ts.resolveTypeReferenceDirective(name, testFile, options, plainHost)
    .resolvedTypeReferenceDirective?.resolvedFileName
const globalsName = ['vitest/globals', 'vitest/global'].find(findGlobals)
if (!globalsName) couldNotTell('vitest global types were not found')
const globalsFile = findGlobals(globalsName)

const jestDom = ts.resolveModuleName('@testing-library/jest-dom', testFile, options, plainHost).resolvedModule
if (!jestDom || !/\.d\.[cm]?ts$/.test(jestDom.resolvedFileName)) {
  couldNotTell('no type declarations were found for @testing-library/jest-dom')
}

// Duplicate identifier, cannot redeclare block-scoped variable, and the
// combined "Definitions of the following identifiers conflict" error.
const CLASH_CODES = [2300, 2451, 6200]
const describeError = d => `TS${d.code}: ${ts.flattenDiagnosticMessageText(d.messageText, '\n')}`

function typeCheck(extraImport) {
  const source = `/// <reference types="${globalsName}" />
${extraImport}
beforeAll(() => {})
describe('suite', () => {
  it('works', () => { expect(1).toBe(1) })
})
export {}
`
  const host = {
    ...plainHost,
    fileExists: f => f === testFile || plainHost.fileExists(f),
    readFile: f => (f === testFile ? source : plainHost.readFile(f)),
    getSourceFile: (f, ...rest) =>
      f === testFile
        ? ts.createSourceFile(f, source, ts.ScriptTarget.ESNext, true)
        : plainHost.getSourceFile(f, ...rest),
  }
  const program = ts.createProgram([testFile], options, host)
  const globals = program.getSourceFile(globalsFile)
  if (!globals) couldNotTell('vitest global types were not loaded')
  return {
    clashes: program.getSemanticDiagnostics(globals).filter(d => CLASH_CODES.includes(d.code)),
    testFileErrors: program.getSemanticDiagnostics(program.getSourceFile(testFile)),
  }
}

// Control: vitest's globals type check fine without jest-dom.
const control = typeCheck('')
const controlErrors = [...control.clashes, ...control.testFileErrors]
if (controlErrors.length) {
  couldNotTell(`vitest globals fail without jest-dom: ${controlErrors.map(describeError).join('\n')}`)
}

const result = typeCheck(`import '@testing-library/jest-dom'`)
await sleep(1200)

const jestClashes = result.clashes.filter(d =>
  d.relatedInformation?.some(info => /[\\/]@types[\\/]jest[\\/]/.test(info.file?.fileName ?? '')),
)
if (jestClashes.length) {
  console.log('BUG: jest types clash with the vitest globals:')
  console.log(jestClashes.map(describeError).join('\n'))
  process.exit(1)
}

const otherErrors = [...result.clashes, ...result.testFileErrors]
if (otherErrors.length) {
  couldNotTell(`unexpected type errors: ${otherErrors.map(describeError).join('\n')}`)
}
console.log('OK: jest-dom and the vitest globals type check together without a clash')
process.exit(0)
