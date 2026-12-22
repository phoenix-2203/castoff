import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { readLockedVersion } from '../src/lockfile.ts';

const reader = (file: string, text: string) => (packageName: string, wanted: string, dir = '.') =>
  readLockedVersion(file, text, { dir, packageName, wanted });

describe('pnpm-lock.yaml', () => {
  // Cut from mui/material-ui, which has two documents in one file.
  const read = reader(
    'pnpm-lock.yaml',
    `---
lockfileVersion: '9.0'

importers:

  .:
    configDependencies: {}
    packageManagerDependencies:
      pnpm:
        specifier: 12.26.0
        version: 12.26.0

packages:

  '@pnpm/exe.darwin-arm64@12.26.0':
    cpu: [arm64]

---
lockfileVersion: '9.0'

importers:

  .:
    devDependencies:
      jsdom:
        specifier: 'catalog:'
        version: 31.0.1
      typescript:
        specifier: npm:@typescript/typescript6@^6.0.2
        version: '@typescript/typescript6@6.0.2'

  packages/mui-material:
    dependencies:
      '@emotion/react':
        specifier: ^11.5.0
        version: 11.14.0(@types/react@19.3.3)(react@19.3.1)
      '@mui/system':
        specifier: workspace:*
        version: link:../mui-system/build

packages:

  vitest@4.0.0:
    peerDependencies:
      jsdom: '*'
`,
  );

  test('reads the folder that asked', () => {
    assert.equal(read('jsdom', 'catalog:'), '31.0.1');
    assert.equal(read('@emotion/react', '^11.5.0', 'packages/mui-material'), '11.14.0');
    assert.equal(read('jsdom', '*', 'packages/mui-material'), null);
  });

  test('does not take a link, an alias or pnpm itself for a version', () => {
    assert.equal(read('@mui/system', 'workspace:*', 'packages/mui-material'), null);
    assert.equal(read('typescript', 'npm:@typescript/typescript6@^6.0.2'), null);
    assert.equal(read('pnpm', '12.26.0'), null);
  });

  test('reads older files, without importers or without a version line', () => {
    const v6 = `lockfileVersion: '6.0'\n\ndevDependencies:\n  jsdom:\n    specifier: ^22.0.0\n    version: 22.1.0\n`;
    const v5 = `lockfileVersion: 5.4\n\nspecifiers:\n  jsdom: ^16.0.0\n\ndevDependencies:\n  jsdom: 16.7.0_canvas@2.0.0\n`;
    assert.equal(reader('pnpm-lock.yaml', v6)('jsdom', '^22.0.0'), '22.1.0');
    assert.equal(reader('pnpm-lock.yaml', v5)('jsdom', '^16.0.0'), '16.7.0');
  });
});

describe('yarn.lock', () => {
  test('reads the first kind', () => {
    const read = reader(
      'yarn.lock',
      `# yarn lockfile v1


"@babel/code-frame@^7.16.7", "@babel/code-frame@^7.27.1":
  version "7.27.1"
  dependencies:
    js-tokens "^4.0.0"

js-tokens@^4.0.0:
  version "4.0.0"

js-tokens@^9.0.0:
  version "9.0.1"
`,
    );
    assert.equal(read('@babel/code-frame', '^7.27.1'), '7.27.1');
    assert.equal(read('js-tokens', '^9.0.0'), '9.0.1');
    assert.equal(read('js-tokens', '^8.0.0'), null);
  });

  test('reads the newer kind', () => {
    const read = reader(
      'yarn.lock',
      `__metadata:
  version: 10

"@babel-baseline/cli@npm:@babel/cli@8.1.7, @babel/cli@npm:^8.1.7":
  version: 8.1.7
  resolution: "@babel/cli@npm:8.1.7"

"tools@workspace:^, tools@workspace:tools":
  version: 0.0.0-use.local
`,
    );
    assert.equal(read('@babel/cli', '^8.1.7'), '8.1.7');
    assert.equal(read('@babel/cli', '^8.0.0'), null);
  });
});

describe('package-lock.json', () => {
  const read = reader(
    'package-lock.json',
    JSON.stringify({
      lockfileVersion: 3,
      packages: {
        'node_modules/semver': { version: '7.8.6' },
        'packages/a/node_modules/semver': { version: '6.3.1' },
        'node_modules/mine': { link: true, version: '1.0.0' },
        'node_modules/alias': { name: 'other', version: '2.0.0' },
      },
    }),
  );

  test('looks in the nearest node_modules first', () => {
    assert.equal(read('semver', '^7.0.0'), '7.8.6');
    assert.equal(read('semver', '^6.0.0', 'packages/a'), '6.3.1');
    assert.equal(read('semver', '^7.0.0', 'packages/b'), '7.8.6');
  });

  test('does not take a link or an alias for a version', () => {
    assert.equal(read('mine', '*'), null);
    assert.equal(read('alias', 'npm:other@2'), null);
    assert.equal(read('toString', '*'), null);
  });

  test('reads the first kind, without packages', () => {
    const text = JSON.stringify({ lockfileVersion: 1, dependencies: { semver: { version: '5.7.2' } } });
    assert.equal(reader('package-lock.json', text)('semver', '^5.0.0'), '5.7.2');
  });
});

test('bun.lock', () => {
  const read = reader(
    'bun.lock',
    `{
  "workspaces": {
    "": { "name": "root", },
    "packages/a": { "name": "a", },
  },
  "packages": {
    "react": ["react@18.3.1", "", {}, "sha512-x"],
    "a/react": ["react@19.0.0", "", {}, "sha512-y"],
    "alias": ["other@2.0.0", "", {}, "sha512-z"],
    "mine": ["mine@workspace:packages/mine"],
  },
}
`,
  );
  assert.equal(read('react', '^18.0.0'), '18.3.1');
  assert.equal(read('react', '^19.0.0', 'packages/a'), '19.0.0');
  assert.equal(read('alias', 'npm:other@2'), null);
  assert.equal(read('mine', 'workspace:*'), null);
});

test('a broken or unknown lockfile gives nothing', () => {
  assert.equal(reader('package-lock.json', '<<<<<<< HEAD')('semver', '^7.0.0'), null);
  assert.equal(reader('bun.lock', '{}')('semver', '^7.0.0'), null);
  assert.equal(reader('Gemfile.lock', 'semver')('semver', '^7.0.0'), null);
});
