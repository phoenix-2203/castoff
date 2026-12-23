import http from 'node:http';
import { once } from 'node:events';
import { isDeepStrictEqual } from 'node:util';
import axios from 'axios';
import { couldNotTell, sleep } from './probe-kit.mjs';

const body = '[false, 5]';

const server = http.createServer((req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/plain' });
  res.end(body);
});
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const url = `http://127.0.0.1:${server.address().port}/test.txt`;

// Setup check: axios reaches the server and receives exactly these bytes.
const control = await axios.get(url, { responseType: 'arraybuffer', proxy: false, timeout: 5000 });
const received = Buffer.from(control.data).toString('utf8');
if (control.status !== 200 || received !== body) {
  couldNotTell(`setup failed: status ${control.status}, body of ${received.length} characters, expected ${body}`);
}

const response = await axios.get(url, { responseType: 'text', proxy: false, timeout: 5000 });
await sleep(1500);

// Only values made here are logged, never what came over the network. In each
// branch the logged value is the one response.data was found to be equal to.
const { data } = response;
const parsed = JSON.parse(body);

if (data === body) {
  console.log(`body sent: ${body}; response.data is string:`, body);
  console.log('bug absent: the raw string was returned');
  process.exit(0);
}
if (isDeepStrictEqual(data, parsed)) {
  console.log(`body sent: ${body}; response.data is object:`, parsed);
  console.log('bug present: the JSON was parsed despite responseType "text"');
  process.exit(1);
}
couldNotTell('response.data is neither the raw string nor the parsed JSON');
