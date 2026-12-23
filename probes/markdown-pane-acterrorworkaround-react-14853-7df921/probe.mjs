import { createRequire } from 'node:module';
import { format } from 'node:util';
import { JSDOM } from 'jsdom';
import { couldNotTell, sleep } from './probe-kit.mjs';

// The environment must exist before React loads. React only emits the
// "not wrapped in act(...)" warning when a `jest` global is defined.
process.env.NODE_ENV = 'test';
const { window } = new JSDOM('<!doctype html><body></body>', { pretendToBeVisual: true });
const globals = {
  window,
  document: window.document,
  navigator: window.navigator,
  requestAnimationFrame: window.requestAnimationFrame.bind(window),
  cancelAnimationFrame: window.cancelAnimationFrame.bind(window),
  jest: {},
  IS_REACT_ACT_ENVIRONMENT: true,
};
for (const [name, value] of Object.entries(globals)) {
  Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
}

let errors = [];
console.error = (...args) => errors.push(format(...args));
const actWarnings = () => errors.filter((text) => /not wrapped in act\(/.test(text));

// require() resolves the test-utils subpath with or without an exports map.
const require = createRequire(import.meta.url);
const React = require('react');
const ReactDOM = require('react-dom');
const { act } = require('react-dom/test-utils');
if (typeof React.useState !== 'function') couldNotTell('React has no hooks');
if (typeof ReactDOM.render !== 'function') couldNotTell('ReactDOM.render is missing');
if (typeof act !== 'function') couldNotTell('act is missing');

function mount() {
  const container = document.body.appendChild(document.createElement('div'));
  const view = { container, setCount: null };
  function Counter() {
    const [count, setCount] = React.useState(0);
    view.setCount = setCount;
    return React.createElement('span', null, String(count));
  }
  ReactDOM.render(React.createElement(Counter), container);
  return view;
}

// Setup check: an update outside act() must render and must be warned about.
const control = mount();
const target = mount();
await sleep(100);
if (control.container.textContent !== '0' || target.container.textContent !== '0') {
  couldNotTell('the components did not render');
}
control.setCount(1);
await sleep(100);
if (control.container.textContent !== '1') couldNotTell('a plain state update did not render');
if (actWarnings().length === 0) couldNotTell('the act warning is not active in this environment');

// The bug: two updates after a promise resolves, inside an async act().
errors = [];
let callbackDone = false;
let settled = false;
let failure;
const result = act(async () => {
  await Promise.resolve();
  target.setCount(1);
  await Promise.resolve();
  target.setCount(2);
  callbackDone = true;
});
// Not awaited directly: where async act() is unsupported, its then() never settles.
Promise.resolve(result).then(
  () => {
    settled = true;
  },
  (error) => {
    failure = error;
  },
);
await sleep(1500);

const text = target.container.textContent;
const warnings = actWarnings();
console.log({ callbackDone, settled, text, actWarnings: warnings.length, errors });

if (!callbackDone) couldNotTell('the async callback did not finish', failure);
if (warnings.length > 0) {
  console.log('Bug present: updates inside async act() were reported as not wrapped in act(...)');
  process.exit(1);
}
if (settled && text === '2') {
  console.log('Bug absent: async act() settled, updates were flushed, no act warning');
  process.exit(0);
}
couldNotTell('no act warning, but async act() did not settle with the updates flushed', failure);
