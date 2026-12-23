import fs from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { couldNotTell, sleep } from './probe-kit.mjs';

const thisFile = fileURLToPath(import.meta.url);
const here = dirname(thisFile);
const app = join(here, 'virtual-app');
const inModules = (...parts) => join(app, 'node_modules', ...parts);

// The script cannot write files, so the fixture packages exist only in memory.
const files = new Map([
  [join(app, 'package.json'), JSON.stringify({ name: 'virtual-app' })],
  [inModules('plain-pkg', 'package.json'), JSON.stringify({ name: 'plain-pkg', main: './lib/main.js' })],
  [inModules('plain-pkg', 'lib', 'main.js'), ''],
  [
    inModules('exports-pkg', 'package.json'),
    JSON.stringify({
      name: 'exports-pkg',
      main: './lib/legacy.js',
      exports: {
        '.': { import: './lib/esm.js', require: './lib/main.js', default: './lib/other.js' },
        './feature': { import: './lib/esm.js', require: './lib/feature-impl.js', default: './lib/other.js' },
      },
    }),
  ],
  ...['legacy', 'esm', 'main', 'other', 'feature-impl'].map(name => [inModules('exports-pkg', 'lib', `${name}.js`), '']),
]);
const isVirtualDir = p => typeof p === 'string' && [...files.keys()].some(f => f.startsWith(p + sep));

// Virtual paths get the stats of a real file or directory; all others pass through.
const standIn = p => (files.has(p) ? thisFile : isVirtualDir(p) ? here : p);
for (const name of ['statSync', 'lstatSync', 'existsSync']) {
  const original = fs[name];
  fs[name] = (p, ...rest) => original(standIn(p), ...rest);
}
const { readFileSync, realpathSync } = fs;
fs.readFileSync = (p, ...rest) => (files.has(p) ? files.get(p) : readFileSync(p, ...rest));
const virtualRealpath = original => (p, ...rest) =>
  files.has(p) || isVirtualDir(p) ? p : original(p, ...rest);
fs.realpathSync = Object.assign(virtualRealpath(realpathSync), {
  native: virtualRealpath(realpathSync.native),
});

// Loaded only now, because its fs wrapper copies the fs functions at load time.
const loaded = (await import('jest-resolve')).default;
const Resolver = loaded?.default ?? loaded;
if (typeof Resolver?.findNodeModule !== 'function') couldNotTell('Resolver.findNodeModule is missing');

const resolveFrom = (basedir, request, conditions) =>
  Resolver.findNodeModule(request, {
    basedir,
    conditions,
    extensions: ['.js'],
    moduleDirectory: ['node_modules'],
    rootDir: basedir,
  });
const requireConditions = ['require', 'node', 'default'];

const control = resolveFrom(app, 'plain-pkg', requireConditions);
console.log('control plain-pkg ->', control);

if (control !== inModules('plain-pkg', 'lib', 'main.js')) {
  // A resolver with native file access cannot see the in-memory packages. Use a real
  // package instead, if its "import" entry differs from its "require" entry.
  const requireEntry = createRequire(import.meta.url).resolve('jest-resolve');
  const importEntry = fileURLToPath(import.meta.resolve('jest-resolve'));
  const actual = resolveFrom(here, 'jest-resolve', ['import', 'node', 'default']);
  await sleep(1500);
  console.log('real package:', { requireEntry, importEntry, actual });
  if (importEntry !== requireEntry && actual === importEntry) process.exit(0);
  couldNotTell('the control package without "exports" did not resolve');
}

const main = resolveFrom(app, 'exports-pkg', requireConditions);
const feature = resolveFrom(app, 'exports-pkg/feature', requireConditions);
await sleep(1500);
console.log('exports-pkg ->', main);
console.log('exports-pkg/feature ->', feature);

const mainFollowsExports = main === inModules('exports-pkg', 'lib', 'main.js');
const featureFollowsExports = feature === inModules('exports-pkg', 'lib', 'feature-impl.js');
if (mainFollowsExports && featureFollowsExports) {
  console.log('"exports" is followed: bug absent');
  process.exit(0);
}
console.log('"exports" is not followed: bug present');
process.exit(1);
