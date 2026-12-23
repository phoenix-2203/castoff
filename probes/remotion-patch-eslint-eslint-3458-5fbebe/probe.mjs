// Does a plugin that is only a dependency of a shareable config load, without
// the user installing it? The probe cannot write files, so two packages exist
// only in memory, laid out like this:
//   <cwd>/node_modules/eslint-config-probe/index.js
//   <cwd>/node_modules/eslint-config-probe/node_modules/eslint-plugin-probe/index.js
import Module, { createRequire } from 'node:module';
import path from 'node:path';
import eslint from 'eslint';
import { couldNotTell, sleep } from './probe-kit.mjs';

const CONFIG = 'eslint-config-probe';
const PLUGIN = 'eslint-plugin-probe';
const cwd = process.cwd();
const configDir = path.join(cwd, 'node_modules', CONFIG);
const configFile = path.join(configDir, 'index.js');
const pluginFile = path.join(configDir, 'node_modules', PLUGIN, 'index.js');

const { ESLint } = eslint;
if (typeof ESLint !== 'function') couldNotTell('eslint exports no ESLint class');

// Which config format does this ESLint class take? Only flat config accepts `true` here.
let flat = true;
try {
  new ESLint({ overrideConfigFile: true });
} catch (error) {
  if (!/overrideConfigFile/.test(error.message)) couldNotTell('ESLint could not be created', error);
  flat = false;
}

const plugin = {
  rules: {
    'no-foo': {
      meta: { schema: [] },
      create: (context) => ({
        Identifier(node) {
          if (node.name === 'foo') context.report({ node, message: 'saw foo' });
        },
      }),
    },
  },
};

// The shareable config, written the way this ESLint expects configs to name plugins.
function loadConfig() {
  const rules = { 'probe/no-foo': 'error' };
  return flat
    ? [{ plugins: { probe: createRequire(configFile)(PLUGIN) }, rules }]
    : { plugins: ['probe'], rules };
}

// Node's own lookup, plus the two in-memory packages. The plugin is found only
// from inside the config package, unless the user installed it as well.
let userInstalledPlugin = false;
const realResolve = Module._resolveFilename;
Module._resolveFilename = function (request, parent, ...rest) {
  if (request === configFile || request === pluginFile) return request;
  if (request === CONFIG) return configFile;
  const fromConfig = (parent?.filename ?? '').startsWith(configDir + path.sep);
  if (request === PLUGIN && (fromConfig || userInstalledPlugin)) return pluginFile;
  return realResolve.call(this, request, parent, ...rest);
};
const realLoad = Module._load;
Module._load = function (request, parent, ...rest) {
  if ([CONFIG, PLUGIN, configFile, pluginFile].includes(request)) {
    return Module._resolveFilename(request, parent) === configFile ? loadConfig() : plugin;
  }
  return realLoad.call(this, request, parent, ...rest);
};

// Lints as a user whose only config is the shareable one.
async function lint() {
  try {
    const options = flat
      ? { overrideConfigFile: true, overrideConfig: createRequire(path.join(cwd, 'eslint.config.js'))(CONFIG) }
      : { useEslintrc: false, overrideConfig: { extends: [CONFIG] } };
    const [result] = await new ESLint({ cwd, ...options }).lintText('foo;\n');
    return { messages: result.messages.map((m) => `${m.ruleId}: ${m.message}`) };
  } catch (error) {
    return { error };
  }
}
const worked = ({ messages }) => messages?.length === 1 && messages[0] === 'probe/no-foo: saw foo';

// Setup check: with the plugin also installed by the user, every version must work.
userInstalledPlugin = true;
const control = await lint();
if (!worked(control)) {
  couldNotTell('the shareable config fails even with the plugin installed by the user', control.error ?? control.messages);
}

// The case from the issue: the plugin is only a dependency of the config.
userInstalledPlugin = false;
const outcome = await lint();
await sleep(1200);

console.log(`config format: ${flat ? 'flat' : 'eslintrc'}`);
console.log('saw:', outcome.error?.message ?? outcome.messages);
if (worked(outcome)) {
  console.log("BUG ABSENT: the plugin was loaded from the config's own location");
  process.exit(0);
}
if (outcome.error?.message.includes(`Cannot find module '${PLUGIN}'`)) {
  console.log("BUG PRESENT: the plugin was not looked up from the config's own location");
  process.exit(1);
}
couldNotTell('unexpected outcome', outcome.error ?? outcome.messages);
