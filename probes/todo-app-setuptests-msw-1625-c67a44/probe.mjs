import { couldNotTell, sleep } from './probe-kit.mjs';

// Like jsdom: a global `location` that exists before msw is loaded.
Object.defineProperty(globalThis, 'location', {
  value: new URL('http://localhost/'),
  configurable: true,
  writable: true,
});

const msw = await import('msw');
const { setupServer } = await import('msw/node');

// The handler URL is absolute, so only the fetch input below is relative.
const url = 'http://localhost/api/movies';
const body = { mocked: true };
const http = msw.http ?? msw.default?.http;
const rest = msw.rest ?? msw.default?.rest;
const HttpResponse = msw.HttpResponse ?? msw.default?.HttpResponse;
if (!http && !rest) couldNotTell('msw exports neither "http" nor "rest"');

const handler = http
  ? http.get(url, () => HttpResponse.json(body))
  : rest.get(url, (req, res, ctx) => res(ctx.json(body)));

setupServer(handler).listen();

// Setup check: the same request with an absolute URL must be mocked.
const control = await (await fetch(url)).json();
if (control?.mocked !== true) couldNotTell('an absolute URL was not mocked', control);
console.log('absolute URL: mocked');

let data;
let error;
fetch('/api/movies')
  .then((response) => response.json())
  .then(
    (value) => { data = value; },
    (reason) => { error = reason; },
  );
await sleep(1500);

if (data?.mocked === true) {
  console.log('BUG ABSENT: the relative URL was resolved and mocked');
  process.exit(0);
}
if (error instanceof TypeError && /Failed to parse URL|Invalid URL/i.test(error.message)) {
  console.log('BUG PRESENT: the relative URL was rejected:', String(error));
  process.exit(1);
}
couldNotTell('the relative URL gave an unexpected result', error ?? data);
