import jsdom from 'jsdom';
import { couldNotTell, sleep } from './probe-kit.mjs';

const { window } = new jsdom.JSDOM('<!DOCTYPE html><body><button>Hello</button></body>');
const { document } = window;
const button = document.querySelector('button');
const active = () => document.activeElement?.localName ?? 'null';

// Setup: focus() and blur() must work on the button while it is enabled.
if (document.activeElement !== document.body) couldNotTell(`body is not active at the start: ${active()}`);
button.focus();
if (document.activeElement !== button) couldNotTell(`focus() did not work: ${active()}`);
button.blur();
if (document.activeElement !== document.body) couldNotTell(`blur() did not work while enabled: ${active()}`);
button.focus();
if (document.activeElement !== button) couldNotTell(`second focus() did not work: ${active()}`);

// The bug: the focused button becomes disabled.
button.disabled = true;
if (!button.hasAttribute('disabled')) couldNotTell('the button did not become disabled');
await sleep(1500);

const afterDisable = document.activeElement;
console.log(`active element after disabling: ${active()}`);

if (afterDisable === document.body) {
  console.log('Bug absent: the body became the active element.');
  process.exit(0);
}
if (afterDisable !== button) couldNotTell('neither the button nor the body is active');

button.blur();
await sleep(1000);
console.log(`active element after blur() on the disabled button: ${active()}`);
console.log('Bug present: the disabled button stayed the active element.');
process.exit(1);
