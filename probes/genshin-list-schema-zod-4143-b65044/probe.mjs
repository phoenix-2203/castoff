import { couldNotTell, sleep } from './probe-kit.mjs';
import * as z from 'zod';

const evaluate = () => 'value';

// Setup: z.object() works with an ordinary function-checking field, and
// z.function() exists and can wrap a function. Both hold with or without the bug.
if (typeof z.function !== 'function') couldNotTell('z.function is missing');

const control = z.object({
  from: z.literal('dynamic'),
  evaluate: z.custom((value) => typeof value === 'function'),
});
if (
  !control.safeParse({ from: 'dynamic', evaluate }).success ||
  control.safeParse({ from: 'dynamic', evaluate: 'not a function' }).success
) {
  couldNotTell('z.object() with a z.custom() field does not work');
}

const functionSchema = z.function();
if (functionSchema.implement(evaluate)() !== 'value') {
  couldNotTell('z.function().implement() does not work');
}

// The bug: the same object, with z.function() as the field. The control passed,
// so an error thrown here comes from z.function() not being a schema.
let good;
let bad;
let thrown;
try {
  const schema = z.object({ from: z.literal('dynamic'), evaluate: functionSchema });
  good = schema.safeParse({ from: 'dynamic', evaluate });
  bad = schema.safeParse({ from: 'dynamic', evaluate: 'not a function' });
} catch (error) {
  thrown = error;
}

await sleep(1500);

console.log('z.function() has safeParse:', typeof functionSchema.safeParse === 'function');
console.log('thrown when used as a field:', thrown ? String(thrown) : 'nothing');
console.log('function value accepted:', good?.success);
console.log('non-function value rejected:', bad ? !bad.success : undefined);

if (thrown) {
  console.log('BUG PRESENT: z.function() cannot be used as a field in z.object()');
  process.exit(1);
}

if (good.success && good.data.evaluate() === 'value' && !bad.success) {
  console.log('BUG ABSENT: z.function() works as a schema that validates a function value');
  process.exit(0);
}

console.log('BUG PRESENT: z.function() as a field does not validate a function value');
process.exit(1);
