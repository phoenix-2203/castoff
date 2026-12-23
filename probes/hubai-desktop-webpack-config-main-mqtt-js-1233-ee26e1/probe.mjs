import { once } from 'node:events';
import { createRequire } from 'node:module';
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

// ws is a dependency of mqtt, so look it up from where mqtt is installed.
function loadWs() {
  try {
    return createRequire(createRequire(import.meta.url).resolve('mqtt'))('ws');
  } catch (error) {
    return couldNotTell('could not load ws, which mqtt depends on', error);
  }
}

// Minimal MQTT-over-WebSocket broker: ws does the handshake, the first packet is answered with CONNACK.
let upgraded = false;
const { Server: WebSocketServer } = loadWs();
const server = new WebSocketServer({ host: '127.0.0.1', port: 0 });
server.on('connection', (socket) => {
  upgraded = true;
  socket.on('error', () => {});
  socket.once('message', () => socket.send(Buffer.from([0x20, 0x02, 0x00, 0x00])));
});
await once(server, 'listening');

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
