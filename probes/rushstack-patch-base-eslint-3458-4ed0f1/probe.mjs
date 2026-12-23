import Module, { createRequire } from 'node:module';
import path from 'node:path';
import eslint from 'eslint';
import { couldNotTell, sleep } from './probe-kit.mjs';

const { ESLint, CLIEngine } = eslint;
if (!ESLint && !CLIEngine) couldNotTell('eslint exports neither ESLint nor CLIEngine');

// Files cannot be written, so this package layout is served from memory:
//   node_modules/eslint-plugin-probe-hoisted              (installed by the user)
//   node_modules/eslint-config-probe/{nested,hoisted}.js  (shareable configs)
//   node_modules/eslint-config-probe/node_modules/eslint-plugin-probe-nested
const modules = path.join(process.cwd(), 'node_modules');
const configDir = path.join(modules, 'eslint-config-probe');
const configFile = (name) => path.join(configDir, `${name}.js`);
const pluginFiles = {
  'eslint-plugin-probe-hoisted': path.join(modules, 'eslint-plugin-probe-hoisted', 'index.js'),
  'eslint-plugin-probe-nested': path.join(configDir, 'node_modules', 'eslint-plugin-probe-nested', 'index.js'),
};
const plugin = {
  rules: {
    flag: {
      meta: { schema: [] },
      create: (context) => ({
        Program(node) {
          context.report({ node, message: 'flagged by plugin' });
        },
      }),
    },
  },
};
const files = new Map(Object.values(pluginFiles).map((file) => [file, plugin]));
for (const name of ['hoisted', 'nested']) {
  files.set(configFile(name), {
    plugins: [`probe-${name}`],
    rules: { [`probe-${name}/flag`]: 2 },
  });
}

// Same visibility as Node's own lookup: the nested plugin is only found from
// inside the shareable config's folder. Anything else gets Node's real error.
const realResolve = Module._resolveFilename;
Module._resolveFilename = function (request, parent, isMain, options) {
  if (files.has(request)) return request;
  const from = options?.paths ?? [parent?.filename ?? ''];
  const inConfig = from.some((p) => `${p}${path.sep}`.startsWith(configDir + path.sep));
  if (request === 'eslint-plugin-probe-hoisted' || (request === 'eslint-plugin-probe-nested' && inConfig)) {
    return pluginFiles[request];
  }
  return realResolve.apply(this, arguments);
};
const realLoad = Module._load;
Module._load = function (request, parent) {
  if (files.has(request) || Object.hasOwn(pluginFiles, request)) {
    return files.get(Module._resolveFilename(request, parent));
  }
  return realLoad.apply(this, arguments);
};

// Versions whose default config system is flat config reject `useEslintrc`.
let flat = false;
if (ESLint) {
  try {
    new ESLint({ useEslintrc: false });
  } catch {
    flat = true;
  }
}

// Lint as a user who only references the shareable config.
async function lint(name) {
  const file = configFile(name);
  const options = flat
    ? {
        overrideConfigFile: true,
        // A flat shareable config loads its plugin itself, from its own location.
        baseConfig: {
          plugins: { [`probe-${name}`]: createRequire(file)(`eslint-plugin-probe-${name}`) },
          rules: files.get(file).rules,
        },
      }
    : { useEslintrc: false, baseConfig: { extends: [file] } };
  const results = ESLint
    ? await new ESLint(options).lintText('var a;\n')
    : new CLIEngine(options).executeOnText('var a;\n').results;
  return results[0].messages;
}
const flagged = (messages) => messages.some((m) => m.message === 'flagged by plugin');

// Setup: the same kind of config works when the user installed the plugin.
const control = await lint('hoisted');
console.log(`config system: ${flat ? 'flat' : 'eslintrc'}; control:`, control);
if (!flagged(control)) couldNotTell('shareable config with a user-installed plugin did not work');

// The bug: the plugin is only installed as a dependency of the shareable config.
const { messages, error } = await lint('nested').then(
  (messages) => ({ messages }),
  (error) => ({ error }),
);
await sleep(1500);

if (error) {
  console.log('linting failed:', error.message);
  if (/Cannot find module 'eslint-plugin-probe-nested'/.test(error.message)) process.exit(1);
  couldNotTell('linting failed for another reason', error);
}
console.log('lint messages:', messages);
if (flagged(messages)) process.exit(0);
couldNotTell('no error, but the plugin rule did not run');
