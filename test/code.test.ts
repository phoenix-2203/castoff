import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { findTakenOut, isSameCode, readCode } from '../src/code.ts';

const read = (text: string, path = 'a.ts') => readCode(path, text)!;
const partsOf = (text: string, path?: string) => read(text, path).parts.map(({ kind, name }) => `${kind} ${name}`);

describe('the names another file can use', () => {
  test('exports, in every way to write one', () => {
    assert.deepEqual(partsOf('export const a = 1, { b, c: [d], ...e } = f; export function g() {} export class H {} export type I = 1;'), [
      ...['export a', 'export b', 'export d', 'export e', 'export g', 'export H', 'export I'],
    ]);
    assert.deepEqual(partsOf("export { x as y }; export * from './z'; export * as w from './w'; export default x;"), [
      ...['export y', "export * from './z'", 'export w', 'export default'],
    ]);
    assert.deepEqual(partsOf('exports.a = 1; module.exports.b = 2; module.exports = c; other.d = 3;', 'a.js'), ['export a', 'export b', 'export default']);
  });

  test('object keys and type members, but nothing private or worked out at run time', () => {
    assert.deepEqual(partsOf("const o = { a: 1, 'b-c': 2, d() {}, e, [f]: 3 }; const { g } = o;"), ['a', 'b-c', 'd', 'e'].map((name) => `object key ${name}`));
    const types = `interface A { a?: string; b(): void }
      type T = { c: 1 };
      enum E { D }
      class C { e = 1; #f = 2; private g = 3; constructor(public h: 1, private i: 2, j: 3) {} k() {} }`;
    assert.deepEqual(partsOf(types), ['a', 'b', 'c', 'D', 'e', 'k', 'h'].map((name) => `type member ${name}`));
  });

  test('JSX, decorators and Flow can be read', () => {
    assert.deepEqual(partsOf('export const A = () => <b title="x">text</b>;', 'a.tsx'), ['export A']);
    assert.deepEqual(partsOf('@dec() export class A { constructor(@inject() b: string) {} }'), ['export A']);
    assert.deepEqual(partsOf('// @flow\nexport type A = {| b: ?string |};', 'a.js'), ['export A', 'type member b']);
  });

  test('what is not JavaScript or TypeScript, or is broken, is null', () => {
    assert.equal(readCode('a.md', 'text'), null);
    assert.equal(readCode('a.ts', 'const = ;'), null);
  });
});

test('code is the same when only comments and white space differ', () => {
  const before = read('// remove later\nconst a = 1; /* b */\nf(`x${a}`, /\\/\\/ no comment/);');
  assert.equal(isSameCode(before, read('const a = 1;\n\nf(`x${a}`,   /\\/\\/ no comment/);')), true);
  assert.equal(isSameCode(before, read('const a = 2;\nf(`x${a}`, /\\/\\/ no comment/);')), false);
  assert.equal(isSameCode(before, read('const a = 1;')), false);
  // A link in a string is code.
  assert.equal(isSameCode(read("f('// one');"), read("f('// two');")), false);
});

test('what is taken out is counted, so a name that is used twice in the file is still noticed', () => {
  const before = read('export const a = { b: 1 }, c = { b: 2 }; export const d = 1;');
  assert.deepEqual(findTakenOut(before, read('export const a = {}, c = { b: 2 };')), [
    { kind: 'object key', name: 'b', left: 1 },
    { kind: 'export', name: 'd', left: 0 },
  ]);
  assert.deepEqual(findTakenOut(before, before), []);
});
