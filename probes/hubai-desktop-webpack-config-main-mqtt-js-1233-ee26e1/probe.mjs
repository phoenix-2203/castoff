import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { couldNotTell, sleep } from './probe-kit.mjs';

// What mqtt sees inside a webpack bundle that runs in Node: __webpack_require__ is a function.
// Recent Node versions ship a global WebSocket, which would hide the failure, so remove it.
globalThis.__webpack_require__ = () => {};
delete globalThis.WebSocket;
if (typeof __webpack_require__ !== 'function' || typeof WebSocket !== 'undefined') {
  couldNotTell('could not prepare the globals');
}

// Import only now, because mqtt detects its runtime while it loads.
const mqttModule = await import('mqtt');
const connect = mqttModule.connect ?? mqttModule.default?.connect;
if (typeof connect !== 'function') couldNotTell('mqtt has no connect function');

// Minimal MQTT-over-WebSocket broker: accept the upgrade, answer the first packet with CONNACK.
let upgraded = false;
const server = createServer();
server.on('upgrade', (request, socket) => {
  upgraded = true;
  const accept = createHash('sha1')
    .update(`${request.headers['sec-websocket-key']}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`)
    .digest('base64');
  socket.on('error', () => {});
  socket.once('data', () => socket.write(Buffer.from([0x82, 0x04, 0x20, 0x02, 0x00, 0x00])));
  socket.write(
    'HTTP/1.1 101 Switching Protocols\r\n' +
      'Upgrade: websocket\r\n' +
      'Connection: Upgrade\r\n' +
      `Sec-WebSocket-Accept: ${accept}\r\n` +
      `Sec-WebSocket-Protocol: ${request.headers['sec-websocket-protocol'] ?? 'mqtt'}\r\n\r\n`,
  );
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));

let connected = false;
const errors = [];
try {
  const client = connect(`ws://127.0.0.1:${server.address().port}`, { reconnectPeriod: 0 });
  client.on('connect', () => { connected = true; });
  client.on('error', (error) => errors.push(error));
} catch (error) {
  errors.push(error); // The bug throws synchronously from connect().
}

await sleep(3000);
console.log({ connected, upgraded, errors: errors.map(String) });

if (errors.some((e) => e?.name === 'ReferenceError' && /WebSocket is not defined/.test(e.message))) {
  console.log('BUG PRESENT: mqtt took the browser WebSocket path in Node');
  process.exit(1);
}
if (connected) {
  console.log('BUG ABSENT: mqtt connected with its Node WebSocket code');
  process.exit(0);
}
couldNotTell('neither a connection nor the reported ReferenceError was seen');
