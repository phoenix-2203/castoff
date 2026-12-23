import { z } from "zod";
import { couldNotTell, sleep } from "./probe-kit.mjs";

// Implements a one-string-argument function and returns a caller that reports
// whether zod let the call through, rejected it, or failed in some other way.
function makeCaller(schema) {
  let received = null;
  const fn = schema.implement((...args) => {
    received = args;
    return "done";
  });
  return (...args) => {
    received = null;
    try {
      fn(...args);
      return { outcome: "accepted", received };
    } catch (error) {
      // Only a validation error (it carries issues) counts as a rejection.
      return Array.isArray(error?.issues)
        ? { outcome: "rejected", issues: error.issues }
        : { outcome: "crashed", error };
    }
  };
}

// The declared argument must be enforced, or the schema says nothing about extras.
const works = (call) =>
  call("a").outcome === "accepted" && call(123).outcome === "rejected";

// zod 3 takes an args tuple. zod 4 ignores that form and takes { input, output }.
let form = "z.function(z.tuple([z.string()]), z.any())";
let call = makeCaller(z.function(z.tuple([z.string()]), z.any()));
if (!works(call)) {
  form = "z.function({ input: [z.string()], output: z.any() })";
  call = makeCaller(z.function({ input: [z.string()], output: z.any() }));
  if (!works(call)) {
    couldNotTell("no function schema form enforced its declared argument");
  }
}
console.log("schema form:", form);

// The bug: an undeclared second argument is silently accepted.
const result = call("a", "extra");
await sleep(1500);
console.log("call with an extra argument:", result.outcome, JSON.stringify(result.issues ?? result.received));

if (result.outcome === "rejected") {
  console.log("Bug absent: the extra argument was rejected.");
  process.exit(0);
}
if (result.outcome === "accepted" && result.received?.length === 2) {
  console.log("Bug present: the extra argument was silently accepted.");
  process.exit(1);
}
couldNotTell("unexpected result for the extra argument", result.error);
