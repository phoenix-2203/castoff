import { JSDOM } from 'jsdom';
import { couldNotTell, sleep } from './probe-kit.mjs';

// pretendToBeVisual enables rendering frames, in case the fixup happens in one.
const { window } = new JSDOM('<!DOCTYPE html><body><button>Hello</button></body>', {
  pretendToBeVisual: true,
});
const { document } = window;
const button = document.querySelector('button');
const active = () => document.activeElement?.nodeName ?? 'null';

// Setup: focus() and blur() must work while the button is enabled.
if (document.activeElement !== document.body) couldNotTell(`initially active: ${active()}`);
button.focus();
if (document.activeElement !== button) couldNotTell(`active after focus(): ${active()}`);
button.blur();
if (document.activeElement !== document.body) couldNotTell(`active after enabled blur(): ${active()}`);
button.focus();
if (document.activeElement !== button) couldNotTell(`active after second focus(): ${active()}`);

button.disabled = true;
await sleep(1500);

if (!button.matches(':disabled') || !button.isConnected) couldNotTell('the button was not disabled in place');

console.log(`active after disabling the focused button: ${active()}`);
if (document.activeElement === document.body) {
  console.log('Bug absent: the body became the active element.');
  process.exit(0);
}
if (document.activeElement !== button) couldNotTell('neither the button nor the body is active');

button.blur();
await sleep(1000);
console.log(`active after blur() on the disabled button: ${active()}`);
console.log('Bug present: the disabled button stayed the active element.');
process.exit(1);
