import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { couldNotTell, sleep } from './probe-kit.mjs';

// The probe cannot write files, so the fixture package is overlaid on `fs` in memory.
const self = fileURLToPath(import.meta.url);
const root = path.join(path.dirname(self), 'virtual-project');
const pkg = path.join(root, 'node_modules', 'exports-fixture');
const main = path.join(pkg, 'main.js');
const target = path.join(pkg, 'dist', 'foo.js');

const files = new Map([
  [
    path.join(pkg, 'package.json'),
    JSON.stringify({
      name: 'exports-fixture',
      version: '1.0.0',
      main: './main.js',
      exports: { '.': './main.js', './foo': './dist/foo.js' },
    }),
  ],
  [main, 'module.exports = "main";'],
  [target, 'module.exports = "foo";'],
]);
const dirs = new Set([root, path.dirname(pkg), pkg, path.dirname(target)]);

const { statSync, readFileSync, realpathSync } = fs;
// Fixture entries borrow the stats of this script and its folder; all else is the real fs.
fs.statSync = (p, ...rest) =>
  statSync(files.has(p) ? self : dirs.has(p) ? path.dirname(self) : p, ...rest);
fs.readFileSync = (p, ...rest) => (files.has(p) ? files.get(p) : readFileSync(p, ...rest));
const overlayRealpath = original => (p, ...rest) =>
  files.has(p) || dirs.has(p) ? p : original(p, ...rest);
fs.realpathSync = Object.assign(overlayRealpath(realpathSync), {
  native: overlayRealpath(realpathSync.native),
});

// Loaded only now, so that jest-resolve picks up the overlaid fs.
const loaded = await import('jest-resolve');
const Resolver = loaded.default?.default ?? loaded.default;
if (typeof Resolver?.findNodeModule !== 'function') {
  couldNotTell('jest-resolve has no findNodeModule');
}

const find = name =>
  Resolver.findNodeModule(name, {
    basedir: root,
    conditions: ['require', 'default'],
    extensions: ['.js'],
    moduleDirectory: ['node_modules'],
    rootDir: root,
  });

// Setup: the package, its package.json and the mapped file are all visible to jest-resolve.
const foundMain = find('exports-fixture');
const foundFile = find(target);
console.log('setup: package ->', foundMain, '| mapped file ->', foundFile);
if (foundMain !== main || foundFile !== target) {
  couldNotTell('jest-resolve does not see the fixture package');
}

const found = find('exports-fixture/foo');
await sleep(1500);
console.log('exports-fixture/foo ->', found);

if (found === target) {
  console.log('The subpath was resolved through "exports": bug absent');
  process.exit(0);
}
if (found === null) {
  console.log('Cannot find module exports-fixture/foo, "exports" was ignored: bug present');
  process.exit(1);
}
couldNotTell(`unexpected result: ${found}`);
