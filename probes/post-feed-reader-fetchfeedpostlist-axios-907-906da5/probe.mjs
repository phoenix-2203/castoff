import http from 'node:http';
import { isDeepStrictEqual } from 'node:util';
import axios from 'axios';
import { couldNotTell, sleep } from './probe-kit.mjs';

const body = '[false,5]';

const server = http.createServer((req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/plain' });
  res.end(body);
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const url = `http://127.0.0.1:${server.address().port}/test.txt`;

// Setup check: with the default transforms replaced, the body must arrive intact.
const control = await axios.get(url, { proxy: false, timeout: 5000, transformResponse: [(data) => data] });
if (control.status !== 200 || control.data !== body) {
  couldNotTell(`setup: expected the raw body, got ${control.status} ${JSON.stringify(control.data)}`);
}

const response = await axios.get(url, { proxy: false, timeout: 5000, responseType: 'text' });
await sleep(1200);

const { data } = response;
console.log(`responseType 'text' gave ${typeof data}: ${JSON.stringify(data)}`);

if (data === body) {
  console.log('Bug absent: response.data is the raw string.');
  process.exit(0);
}
if (isDeepStrictEqual(data, JSON.parse(body))) {
  console.log('Bug present: response.data was parsed as JSON.');
  process.exit(1);
}
couldNotTell('response.data is neither the raw string nor the parsed JSON');
