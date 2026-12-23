import { JSDOM } from 'jsdom';
import { couldNotTell, sleep } from './probe-kit.mjs';

const { document } = new JSDOM('<!DOCTYPE html><body><button>Hello</button></body>').window;
const button = document.querySelector('button');
const active = () => document.activeElement?.tagName ?? 'null';

// Setup: an enabled button must be able to take the focus.
if (!button || document.activeElement !== document.body) {
  couldNotTell(`before focus, activeElement is ${active()}, expected BODY`);
}
button.focus();
if (document.activeElement !== button) {
  couldNotTell(`after focus(), activeElement is ${active()}, expected BUTTON`);
}

button.disabled = true;
if (!button.hasAttribute('disabled')) {
  couldNotTell('the button did not become disabled');
}
await sleep(1500);

console.log('activeElement after disabling the focused button:', active());
if (document.activeElement === document.body) {
  console.log('Bug absent: the focus moved to the body.');
  process.exit(0);
}
if (document.activeElement !== button) {
  couldNotTell('activeElement is neither the button nor the body');
}

// The disabled button is still active, which is the bug. Show what blur() does too.
button.blur();
await sleep(1500);
console.log('activeElement after blur() on the disabled button:', active());
console.log('Bug present: activeElement kept pointing at the disabled button.');
process.exit(1);
