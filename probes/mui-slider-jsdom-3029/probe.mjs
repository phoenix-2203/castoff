import jsdom from "jsdom";
import { couldNotTell, sleep } from "./probe-kit.mjs";

const { window } = new jsdom.JSDOM("<!DOCTYPE html><body><button>Hello</button></body>");
const { document } = window;
const button = document.querySelector("button");
const active = () => document.activeElement?.localName ?? "null";

// Setup: the enabled button must be able to take focus.
if (document.activeElement !== document.body) {
  couldNotTell(`expected body to be active at first, saw ${active()}`);
}
button.focus();
console.log("after focus():", active());
if (document.activeElement !== button) {
  couldNotTell("the button did not become the active element");
}

// Trigger: disabling the focused button should make body the active element.
button.disabled = true;
if (!button.hasAttribute("disabled") || !button.isConnected) {
  couldNotTell("the button was not disabled in place");
}
await sleep(1500);

const afterDisable = document.activeElement;
console.log("after disabling:", active());

if (afterDisable === document.body) {
  console.log("bug absent: focus moved to body");
  process.exit(0);
}
if (afterDisable === button) {
  button.blur();
  console.log("after blur():", active());
  console.log("bug present: the disabled button is still the active element");
  process.exit(1);
}
couldNotTell(`unexpected active element after disabling: ${active()}`);
