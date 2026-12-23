import http from 'node:http';
import { once } from 'node:events';
import axios from 'axios';
import { couldNotTell, sleep } from './probe-kit.mjs';

// A local tunneling proxy. It answers plain http:// requests itself, accepts CONNECT,
// and hangs up on an https:// request that is sent to it without a tunnel.
const seen = [];
let tunnelTarget;
let tlsStarted = false;

const proxy = http.createServer((req, res) => {
  seen.push(`${req.method} ${req.url}`);
  if (req.url.startsWith('http://')) res.end('via proxy');
  else req.socket.destroy();
});
proxy.on('connect', (req, socket, head) => {
  seen.push(`CONNECT ${req.url}`);
  tunnelTarget = req.url;
  socket.on('error', () => {});
  const onBytes = (bytes) => {
    tlsStarted = bytes[0] === 0x16; // TLS handshake record (Client Hello)
    socket.destroy();
  };
  socket.write('HTTP/1.1 200 Connection Established\r\n\r\n');
  if (head.length) onBytes(head);
  else socket.once('data', onBytes);
});
proxy.listen(0, '127.0.0.1');
await once(proxy, 'listening');

// Only our proxy settings may count, whatever the machine has configured.
for (const key of Object.keys(process.env)) {
  if (/proxy$/i.test(key)) delete process.env[key];
}
const proxyUrl = `http://127.0.0.1:${proxy.address().port}`;
process.env.http_proxy = proxyUrl;
process.env.https_proxy = proxyUrl;

// Setup check: a plain http:// POST must reach the proxy through the environment settings.
const setup = await axios
  .post('http://target.test/setup', {}, { timeout: 5000 })
  .catch((error) => couldNotTell('the http:// request through the proxy failed', error.message));
if (setup.data !== 'via proxy') couldNotTell('the http:// request did not use the proxy');
seen.length = 0;

// The bug: the same POST to an https:// destination.
// It always fails here, as no real destination exists; what counts is what the proxy received.
let outcome = 'still pending';
axios.post('https://target.test/repos', {}, { timeout: 5000 }).then(
  (response) => { outcome = `status ${response.status}`; },
  (error) => { outcome = `error: ${error.message}`; },
);
await sleep(2000);

console.log('proxy received:', seen, '| TLS started in tunnel:', tlsStarted, '| axios:', outcome);

if (seen.some((line) => line.startsWith('POST '))) {
  console.log('BUG PRESENT: the POST for https:// went straight to the proxy, without a tunnel');
  process.exit(1);
}
if (tunnelTarget === 'target.test:443' && tlsStarted) {
  console.log('BUG ABSENT: axios opened a CONNECT tunnel and started TLS through it');
  process.exit(0);
}
couldNotTell('the proxy saw neither a direct POST nor a working tunnel');
