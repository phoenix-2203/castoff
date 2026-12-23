import jsdom from "jsdom";
import { couldNotTell, sleep } from "./probe-kit.mjs";

const EXPECTED = "hello blob";

const { window } = new jsdom.JSDOM("<!doctype html><p>probe</p>");
const blob = new window.Blob(["hello ", "blob"], { type: "text/plain" });

// Setup: the blob must really hold the contents, as seen through FileReader.
const reader = new window.FileReader();
reader.readAsText(blob);
await sleep(1000);
if (blob.size !== EXPECTED.length || reader.result !== EXPECTED) {
  couldNotTell(`setup failed: size=${blob.size}, FileReader result=${JSON.stringify(reader.result)}`);
}

// The bug: blob.text is missing, so calling it throws a TypeError.
let returned;
let thrown;
try {
  returned = blob.text();
} catch (error) {
  thrown = error;
}
await sleep(1500);

console.log(`typeof blob.text: ${typeof blob.text}`);
if (thrown) {
  console.log(`blob.text() threw: ${thrown}`);
  if (typeof blob.text === "undefined") {
    console.log("bug present: Blob does not implement text()");
    process.exit(1);
  }
  couldNotTell("blob.text exists but calling it threw", thrown);
}

const isPromise = typeof returned?.then === "function";
const text = await Promise.race([returned, sleep(3000)]); // undefined if it never settles
console.log(`blob.text() returned a promise: ${isPromise}, value: ${JSON.stringify(text)}`);
if (isPromise && text === EXPECTED) {
  console.log("bug absent: blob.text() resolved with the contents");
  process.exit(0);
}
couldNotTell("blob.text() exists but did not resolve with the contents");
