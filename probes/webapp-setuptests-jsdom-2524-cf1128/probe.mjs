import jsdom from 'jsdom';
import { couldNotTell, sleep } from './probe-kit.mjs';

const { window } = new jsdom.JSDOM('<!DOCTYPE html><p>hi</p>', { runScripts: 'outside-only' });

// Setup: code must run inside the window and see the globals jsdom does expose.
const setup = window.eval('typeof document + "," + typeof DOMParser + "," + typeof NoSuchGlobal');
if (setup !== 'object,function,undefined') {
  couldNotTell(`code does not run properly inside the jsdom window: ${setup}`);
}

await sleep(1500);

// Runs a snippet as window code and reports its value or its error as a string.
const run = (code) =>
  window.eval(`(() => { try { return String(${code}); } catch (e) { return e.name + ': ' + e.message; } })()`);

const encoded = run(`Array.from(new TextEncoder().encode('h\\u20ac'))`);
const decoded = run(`new TextDecoder().decode(new Uint8Array([104, 226, 130, 172]))`);
console.log('TextEncoder in window:', encoded);
console.log('TextDecoder in window:', decoded);

if (encoded === '104,226,130,172' && decoded === 'h\u20ac') {
  console.log('BUG ABSENT: both globals exist in the window and work');
  process.exit(0);
}
if (
  encoded === 'ReferenceError: TextEncoder is not defined' ||
  decoded === 'ReferenceError: TextDecoder is not defined'
) {
  console.log('BUG PRESENT: the window does not expose both globals');
  process.exit(1);
}
couldNotTell('the globals exist, but gave an unexpected result');
