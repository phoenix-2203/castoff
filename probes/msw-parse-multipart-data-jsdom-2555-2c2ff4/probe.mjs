import { JSDOM } from 'jsdom';
import { couldNotTell, sleep } from './probe-kit.mjs';

const CONTENTS = 'hello blob \u20ac';

const { window } = new JSDOM('<!doctype html>', { url: 'https://example.org/' });
const blob = new window.Blob(['hello ', 'blob \u20ac'], { type: 'text/plain' });

// Setup: the blob must hold the contents, as read by the long-standing FileReader API.
const reader = new window.FileReader();
reader.readAsText(blob);
for (let i = 0; i < 50 && reader.readyState !== 2; i++) await sleep(100);
if (reader.readyState !== 2 || reader.result !== CONTENTS) {
  couldNotTell(`FileReader could not read the blob: ${JSON.stringify(reader.result)}`, reader.error);
}

// The bug: blob.text is not a function, so calling it throws a TypeError.
let thrown;
let settled;
try {
  blob.text().then(
    (value) => { settled = { value }; },
    (error) => { settled = { error }; },
  );
} catch (error) {
  thrown = error;
}
await sleep(1500);

console.log('typeof blob.text:', typeof blob.text);
console.log('blob.text() threw:', thrown ? String(thrown) : 'nothing');
console.log('blob.text() settled with:', settled);

if (thrown && typeof blob.text === 'undefined') {
  console.log('BUG PRESENT: blob.text() is not implemented');
  process.exit(1);
}
if (settled?.value === CONTENTS) {
  console.log('BUG ABSENT: blob.text() resolved to the contents of the blob');
  process.exit(0);
}
couldNotTell('blob.text() exists but did not resolve to the contents of the blob', thrown ?? settled?.error);
