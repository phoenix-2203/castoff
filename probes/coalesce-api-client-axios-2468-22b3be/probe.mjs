import axios from 'axios';
import { couldNotTell, sleep } from './probe-kit.mjs';

// Setup: getUri must exist and work without a baseURL.
if (typeof axios?.getUri !== 'function') {
  couldNotTell('axios.getUri is not a function');
}
const plain = axios.getUri({ method: 'post', url: '/user/12345', params: { a: 1 } });
console.log('without baseURL:', plain);
if (plain !== '/user/12345?a=1') {
  couldNotTell(`getUri without baseURL returned ${JSON.stringify(plain)}`);
}

// The bug: baseURL is ignored.
const uri = axios.getUri({ method: 'post', url: '/user/12345', baseURL: '/foo' });
await sleep(1000);
console.log('with baseURL "/foo":', uri);

if (uri === '/foo/user/12345') {
  console.log('bug absent: baseURL is used');
  process.exit(0);
}
if (uri === '/user/12345') {
  console.log('bug present: baseURL is ignored');
  process.exit(1);
}
couldNotTell(`unexpected result ${JSON.stringify(uri)}`);
