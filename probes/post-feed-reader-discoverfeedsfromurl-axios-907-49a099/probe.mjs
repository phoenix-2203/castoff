import http from 'node:http';
import { isDeepStrictEqual } from 'node:util';
import axios from 'axios';
import { couldNotTell, sleep } from './probe-kit.mjs';

const bodies = {
  '/plain': 'just some words',
  '/array': '[false,5]',
  '/object': '{"a": 1}',
};

const server = http.createServer((req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/plain' });
  res.end(bodies[req.url]);
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const base = `http://127.0.0.1:${server.address().port}`;

const getText = (path) =>
  axios.get(base + path, { responseType: 'text', proxy: false, timeout: 5000 });

// Setup check: a body that is not JSON must arrive unchanged.
const plain = await getText('/plain');
if (plain.status !== 200 || plain.data !== bodies['/plain']) {
  couldNotTell('a plain text response did not arrive as sent', plain.data);
}

// The bug: bodies that are valid JSON.
const array = await getText('/array');
const object = await getText('/object');
await sleep(1500);

const results = [
  [bodies['/array'], array.data],
  [bodies['/object'], object.data],
];
for (const [sent, got] of results) {
  console.log('sent:', sent, '| response.data is of type', typeof got, ':', got);
}

if (results.every(([sent, got]) => got === sent)) {
  console.log("Bug absent: responseType 'text' returned the raw strings.");
  process.exit(0);
}
if (results.some(([sent, got]) => isDeepStrictEqual(got, JSON.parse(sent)))) {
  console.log("Bug present: responseType 'text' returned parsed JSON.");
  process.exit(1);
}
couldNotTell('response.data was neither the raw string nor the parsed JSON');
