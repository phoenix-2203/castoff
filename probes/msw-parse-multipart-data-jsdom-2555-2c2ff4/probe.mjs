import jsdom from 'jsdom';
import { couldNotTell, sleep } from './probe-kit.mjs';

const CONTENT = 'héllo blob';

const { window } = new jsdom.JSDOM('<!DOCTYPE html>');
const blob = new window.Blob([CONTENT], { type: 'text/plain' });

// Setup check: the blob holds the content, as read through the older FileReader API.
const viaReader = await new Promise((resolve, reject) => {
  const reader = new window.FileReader();
  reader.onload = () => resolve(reader.result);
  reader.onerror = () => reject(reader.error);
  reader.readAsText(blob);
});
if (viaReader !== CONTENT) {
  couldNotTell(`FileReader read ${JSON.stringify(viaReader)} from the blob`);
}

// The action: call blob.text(). Without the method this would be a TypeError.
const methodType = typeof blob.text;
let returnedPromise = false;
let text;
if (methodType === 'function') {
  const returned = blob.text();
  returnedPromise = typeof returned?.then === 'function';
  if (returnedPromise) returned.then((value) => { text = value; });
}

await sleep(1500);

console.log('typeof blob.text:', methodType);
console.log('returned a promise:', returnedPromise);
console.log('resolved with:', JSON.stringify(text));

if (methodType === 'undefined' && typeof blob.text === 'undefined') {
  console.log('Bug present: blob.text is not a function');
  process.exit(1);
}
if (returnedPromise && text === CONTENT) {
  console.log('Bug absent: blob.text() resolved with the blob contents');
  process.exit(0);
}
couldNotTell('blob.text exists but did not resolve with the blob contents');
